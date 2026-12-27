import { join } from "node:path";
import { Context, Effect, Layer, Option, Stream } from "effect";
import type { FileSystem, Path } from "effect";
import { FetchHttpClient } from "effect/http";
import { KeyValueStore, Persistence } from "effect/persistence";
import type { PlatformError } from "effect/PlatformError";
import type { Account } from "../accounts.ts";
import { readCompanyName } from "./company-name.ts";
import { HostNames } from "./host-names.ts";
import { McpRegistry } from "./mcp-registry.ts";
import { findProof, mayBelong } from "./rule.ts";
import type { Question, Relation, Tie } from "./rule.ts";
import { SOURCES } from "./sources.ts";
import { rank, survey, unique } from "./survey.ts";
import type { Survey } from "./survey.ts";
import type { Unanswered } from "./unanswered.ts";
import { WebPages } from "./web-pages.ts";
import { WebsiteLists } from "./website-lists.ts";

export type Finding = Readonly<{
  relation: Relation;
  /** What proves that the account is the company's own. */
  proof: Tie | null;
  /**
   * The best-known website with the company's name, from each list. One means that the lists
   * agree on it, none that no well-known website has that name.
   */
  wellKnown: readonly string[];
}>;

/** What was found until now. When an answer is missing, nothing follows from what was not found. */
type Found = Readonly<{ ties: readonly Tie[]; isComplete: boolean }>;
type Services = HostNames | McpRegistry | WebPages | WebsiteLists;

const NOBODY_KNOWS: Finding = { relation: "unconfirmed", proof: null, wellKnown: [] };

const addAnswer = ({ ties, isComplete }: Found, answer: Option.Option<readonly Tie[]>): Found => ({
  ties: [...ties, ...Option.getOrElse(answer, () => [])],
  isComplete: isComplete && Option.isSome(answer),
});

/** Asks one source after the other, until something proves that the account is the company's. */
const askSources = (question: Question, known: Survey): Effect.Effect<Found, never, Services> => {
  const nothingYet: Found = { ties: [], isComplete: known.isComplete };
  return Stream.fromIterable(SOURCES).pipe(
    Stream.mapEffect((ask) => ask(question, known).pipe(Effect.option)),
    Stream.scan(() => nothingYet, addAnswer),
    Stream.takeUntil(({ ties }) => findProof(question, known.competition, ties) !== null),
    Stream.runLast,
    Effect.map(Option.getOrElse(() => nothingYet))
  );
};

const relate = Effect.fnUntraced(
  function* (name: string, account: Account): Effect.fn.Return<Finding, Unanswered, Services> {
    const question: Question = { company: readCompanyName(name), account };
    const rankings = yield* rank(question);
    const wellKnown = unique(rankings.flatMap(({ rivals }) => rivals.slice(0, 1)));
    // A person's account is never a company's, whatever its pages say.
    if (account.isPersonal) return { relation: "unrelated", proof: null, wellKnown };
    const known = yield* survey(question, rankings);
    const { ties, isComplete } = yield* askSources(question, known);
    const proof = findProof(question, known.competition, ties);
    if (proof !== null) return { relation: "proven", proof, wellKnown };
    const isRuledOut = isComplete && !mayBelong(question, known.competition, ties);
    return { relation: isRuledOut ? "unrelated" : "unconfirmed", proof: null, wellKnown };
  },
  Effect.orElseSucceed(() => NOBODY_KNOWS)
);

type Options = Readonly<{
  /** Where answers and lists are kept. It can be deleted at any time. */
  dir: string;
  /** The list of well-known websites that comes with the tool. */
  majesticFile: string;
}>;
type Files = FileSystem.FileSystem | Path.Path;

const outsideWorld = ({
  dir,
  majesticFile,
}: Options): Layer.Layer<Services, PlatformError, Files> => {
  const answers = KeyValueStore.layerFileSystem(join(dir, "answers"));
  return Layer.mergeAll(
    HostNames.layer,
    McpRegistry.layer,
    WebPages.layer,
    WebsiteLists.layer({ dir: join(dir, "lists"), majesticFile })
  ).pipe(
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(Persistence.layerKvs.pipe(Layer.provide(answers)))
  );
};

const make = Effect.gen(function* () {
  const services = yield* Effect.context<Services>();
  return AccountProof.of({
    relate: (company, account) => relate(company, account).pipe(Effect.provideContext(services)),
  });
});

/** Finds out, without any list of companies, whether a GitHub account belongs to a company. */
export class AccountProof extends Context.Service<
  AccountProof,
  { readonly relate: (company: string, account: Account) => Effect.Effect<Finding> }
>()("skill-issue/core/proof/AccountProof") {
  static readonly layerNoDeps: Layer.Layer<AccountProof, never, Services> = Layer.effect(
    AccountProof,
    make
  );

  static readonly layer = (options: Options): Layer.Layer<AccountProof, PlatformError, Files> =>
    AccountProof.layerNoDeps.pipe(Layer.provide(outsideWorld(options)));
}
