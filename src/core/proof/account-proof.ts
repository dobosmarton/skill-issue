import { Context, Effect, Layer, Option, Stream } from "effect";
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
   * agree on it, none that no well-known website has that name. Null when nobody could tell.
   */
  wellKnown: readonly string[] | null;
  /** False when somebody who matters gave no answer. Then what was not found proves nothing. */
  isComplete: boolean;
}>;

/** Whether an account clearly is not the company's, and nobody can doubt which company is meant. */
export const isDisproved = ({ relation, wellKnown }: Finding): boolean =>
  relation === "unrelated" && wellKnown?.length === 1;

/** What was found until now. When an answer is missing, nothing follows from what was not found. */
type Found = Readonly<{ ties: readonly Tie[]; isComplete: boolean }>;
type Services = HostNames | McpRegistry | WebPages | WebsiteLists;

const NOBODY_KNOWS: Finding = {
  relation: "unconfirmed",
  proof: null,
  wellKnown: null,
  isComplete: false,
};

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
  function* (
    name: string,
    account: Account | null
  ): Effect.fn.Return<Finding, Unanswered, Services> {
    const company = readCompanyName(name);
    const rankings = yield* rank(company, account?.homepage ?? null);
    const wellKnown = unique(rankings.flatMap(({ rivals }) => rivals.slice(0, 1)));
    if (account === null) return { ...NOBODY_KNOWS, wellKnown };
    // A person's account is never a company's, whatever its pages say.
    if (account.isPersonal) {
      return { relation: "unrelated", proof: null, wellKnown, isComplete: true };
    }
    const question: Question = { company, account };
    const known = yield* survey(question, rankings);
    const { ties, isComplete } = yield* askSources(question, known);
    const proof = findProof(question, known.competition, ties);
    if (proof !== null) return { relation: "proven", proof, wellKnown, isComplete };
    const isRuledOut = isComplete && !mayBelong(question, known.competition, ties);
    const relation = isRuledOut ? "unrelated" : "unconfirmed";
    return { relation, proof, wellKnown, isComplete };
  },
  Effect.orElseSucceed(() => NOBODY_KNOWS)
);

const make = Effect.gen(function* () {
  const services = yield* Effect.context<Services>();
  return AccountProof.of({
    relate: (company, account) => relate(company, account).pipe(Effect.provideContext(services)),
  });
});

/** Finds out, without any list of companies, whether a GitHub account belongs to a company. */
export class AccountProof extends Context.Service<
  AccountProof,
  {
    /** Without an account, only the well-known websites with the company's name are looked up. */
    readonly relate: (company: string, account: Account | null) => Effect.Effect<Finding>;
  }
>()("skill-issue/core/proof/AccountProof") {
  static readonly layer: Layer.Layer<AccountProof, never, Services> = Layer.effect(
    AccountProof,
    make
  );
}
