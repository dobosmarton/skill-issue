import { Cache, Context, Effect, Exit, Layer, Semaphore } from "effect";
import type { Duration } from "effect";
import type { Assessment } from "../core/assessment.ts";
import { inspect } from "../core/checker.ts";
import type { InspectionServices } from "../core/checker.ts";
import type { ReadError, RepositoryUnavailable } from "../core/errors.ts";
import { toFileMap } from "../core/git.ts";
import { checkWebsite } from "../core/install-check.ts";
import { readPlugins, readSkills, toSubject } from "../core/offers.ts";
import type { Offer } from "../core/offers.ts";
import { Repositories } from "../core/repositories.ts";
import { readRepositoryFolder } from "../core/repository-files.ts";
import type { Version } from "../core/versions.ts";
import { LinkProblem } from "./api.ts";
import type { Choice, EarlierCheck, Found, Report, Target } from "./api.ts";
import { chooseOffers } from "./choose.ts";
import { today } from "./day.ts";
import { parseLink } from "./link.ts";
import type { Link } from "./link.ts";
import { ReportMemory } from "./report-memory.ts";

type Services = InspectionServices | ReportMemory;
type Checking<A, E = LinkProblem> = Effect.fn.Return<A, E, Services>;
/** An agent can ask without the protection that the page has against bots. */
type Asker = "visitor" | "agent";
type Question = Readonly<{ target: Target; asker: Asker }>;
type RepositoryLink = Extract<Link, { kind: "repository" }>;

/** A check mostly waits for others. The limit is there for the memory that its files take. */
const CHECKS_AT_ONCE = 20;
const MAX_REMEMBERED = 1_000;
const MAX_NAME = 200;
const MAX_DESCRIPTION = 2_000;
const REMEMBER_REPORT = "10 minutes";
/** What is missing may be there again soon, but trying costs another review. */
const REMEMBER_INCOMPLETE = "1 minute";
/** A problem can be over in a moment, so it is not remembered for long. */
const REMEMBER_PROBLEM = "5 seconds";

const UNREADABLE =
  "This is not a link to a skill. Paste a link from GitHub or skills.sh, or an install command.";
const NOT_ON_GITHUB =
  "Only skills on GitHub can be checked here. If this page links to a GitHub repository, paste that link.";
const NO_SKILL =
  "There is no skill or plugin at this address. A skill is a folder with a file called SKILL.md.";
const NOT_FOUND = "Check the link. The repository may be private, deleted or very large.";

const explainUnavailable = ({ message }: RepositoryUnavailable | ReadError): LinkProblem =>
  new LinkProblem({ message: `Could not read ${message}. ${NOT_FOUND}` });

const readOffers = Effect.fnUntraced(function* (
  repo: string,
  commit: string
): Checking<readonly Offer[], RepositoryUnavailable> {
  const repository = yield* (yield* Repositories).open(repo);
  const files = toFileMap(yield* repository.entries("", commit));
  const skills = yield* readSkills(repository, files);
  return [...(yield* readPlugins(repository, files, skills)), ...skills];
}, Effect.mapError(explainUnavailable));

const resolve = Effect.fnUntraced(function* (
  repo: string,
  address: string
): Checking<Version, RepositoryUnavailable> {
  const repository = yield* (yield* Repositories).open(repo);
  return yield* repository.resolve(address);
}, Effect.mapError(explainUnavailable));

/**
 * GitHub shows every fork's commits under the address of the original, so a link can carry a
 * well-known name and lead to a stranger's files.
 */
const warnAboutFork = (assessment: Assessment, repo: string): Assessment => ({
  verdict: "blocked",
  headline: `This link does not lead to a version that github.com/${repo} published.`,
  problems: ["version from a fork", ...assessment.problems],
  dangers: assessment.dangers,
  details: [
    "None of its branches or tags contain this version. GitHub also shows versions from other people's forks under this address.",
    assessment.headline,
    ...assessment.details,
  ],
});

// Anything longer is no real name or description, and would only fill the memory.
const nameOf = ({ name }: Offer): string => name.slice(0, MAX_NAME);
const describe = ({ self }: Offer): string | null =>
  self[0]?.description?.slice(0, MAX_DESCRIPTION) ?? null;

const toChoice = (offer: Offer, repo: string, commit: string): Choice => ({
  repo,
  commit,
  folder: offer.folder,
  kind: offer.kind,
  name: nameOf(offer),
  description: describe(offer),
  skillCount: offer.kind === "plugin" ? offer.self.length - 1 : 1,
});

const findInRepository = Effect.fnUntraced(function* ({
  slug: repo,
  address,
  names,
}: RepositoryLink): Checking<Found> {
  const { commit, path } = yield* resolve(repo, address);
  const chosen = chooseOffers(yield* readOffers(repo, commit), path, names);
  if (chosen.length === 0) return yield* new LinkProblem({ message: NO_SKILL });
  const choices = chosen.map((offer) => toChoice(offer, repo, commit));
  return { _tag: "Repository", repo, commit, folder: path, choices };
});

const find = Effect.fnUntraced(function* (pasted: string): Checking<Found> {
  const link = parseLink(pasted);
  if (link === null) return yield* new LinkProblem({ message: UNREADABLE });
  if (link.kind === "repository") return yield* findInRepository(link);
  const assessment = yield* checkWebsite(link.source);
  if (assessment === null) return yield* new LinkProblem({ message: NOT_ON_GITHUB });
  return { _tag: "Website", assessment };
});

const inspectOffer = Effect.fnUntraced(function* (
  offer: Offer,
  repo: string,
  { commit, isPublished }: Version
): Checking<Assessment, RepositoryUnavailable | ReadError> {
  const repository = yield* (yield* Repositories).open(repo);
  const { files, source } = yield* readRepositoryFolder(repository, offer.folder, commit);
  const assessment = yield* inspect(toSubject(offer, files, repo, commit), source);
  if (isPublished || assessment.verdict === "verified") return assessment;
  // A fork can also hold files that the repository did publish.
  const published = yield* repository.match(files, offer.folder, null);
  return published?.different.length === 0 ? assessment : warnAboutFork(assessment, repo);
});

/** Whether trying again soon would give the same answer. */
const isComplete = ({ assessment }: Report): boolean =>
  assessment.isFullyRead !== false && assessment.isReviewed !== false;

const keepForEveryone = Effect.fnUntraced(function* (
  report: Report,
  { isPublished }: Version,
  asker: Asker
): Checking<void, never> {
  if (!isComplete(report)) return;
  const memory = yield* ReportMemory;
  yield* memory.keep(report);
  // Nobody should find a stranger's version in the list under a well-known name, and no program
  // should be able to put something on the start page.
  if (isPublished && asker === "visitor") yield* memory.addToList(report);
});

const makeReport = Effect.fnUntraced(function* ({ target, asker }: Question): Checking<Report> {
  const { repo, folder, kind } = target;
  const version = yield* resolve(repo, target.commit);
  const offers = yield* readOffers(repo, version.commit);
  const offer = offers.find((one) => one.kind === kind && one.folder === folder);
  if (!offer) return yield* new LinkProblem({ message: NO_SKILL });

  const assessment = yield* inspectOffer(offer, repo, version).pipe(
    Effect.mapError(explainUnavailable)
  );
  const report: Report = {
    ...target,
    name: nameOf(offer),
    description: describe(offer),
    assessment,
    checkedOn: yield* today,
    hasOthers: offers.length > 1,
  };
  yield* keepForEveryone(report, version, asker);
  return report;
});

const check = Effect.fnUntraced(function* (question: Question): Checking<Report> {
  const remembered = yield* (yield* ReportMemory).find(question.target);
  return remembered ?? (yield* makeReport(question));
});

/** Whoever asks for this again and again must not learn when somebody else checks it. */
const recall = Effect.fnUntraced(function* (target: Target): Checking<Report | null, never> {
  const remembered = yield* (yield* ReportMemory).find(target);
  return remembered?.checkedOn === (yield* today) ? null : remembered;
});

/** How long a report is given to others without looking it up in the shared memory. */
export const rememberReport = (report: Report): Duration.Input =>
  isComplete(report) ? REMEMBER_REPORT : REMEMBER_INCOMPLETE;

export const rememberFor: (result: Exit.Exit<Report, LinkProblem>) => Duration.Input = Exit.match({
  onFailure: () => REMEMBER_PROBLEM,
  onSuccess: rememberReport,
});

const make = Effect.gen(function* () {
  const services = yield* Effect.context<Services>();
  const places = yield* Semaphore.make(CHECKS_AT_ONCE);
  const answer = <A>(
    asked: Effect.Effect<A, LinkProblem, Services>
  ): Effect.Effect<A, LinkProblem> =>
    asked.pipe(Semaphore.withPermit(places), Effect.provideContext(services));

  const reports = yield* Cache.makeWith((question: Question) => answer(check(question)), {
    capacity: MAX_REMEMBERED,
    timeToLive: rememberFor,
  });
  return {
    find: (pasted: string): Effect.Effect<Found, LinkProblem> => answer(find(pasted)),
    check: (target: Target, asker: Asker): Effect.Effect<Report, LinkProblem> =>
      Cache.get(reports, { target, asker }),
    recall: (target: Target): Effect.Effect<Report | null> =>
      recall(target).pipe(Effect.provideContext(services)),
    earlier: (yield* ReportMemory).earlier,
  };
});

/** Answers what the website asks. Results are shared by everyone who asks for the same version. */
export class Checks extends Context.Service<
  Checks,
  {
    readonly find: (pasted: string) => Effect.Effect<Found, LinkProblem>;
    readonly check: (target: Target, asker: Asker) => Effect.Effect<Report, LinkProblem>;
    /** What is remembered from an earlier day, without checking anything. */
    readonly recall: (target: Target) => Effect.Effect<Report | null>;
    readonly earlier: Effect.Effect<readonly EarlierCheck[]>;
  }
>()("skill-issue/web/Checks") {
  static readonly layer: Layer.Layer<Checks, never, Services> = Layer.effect(Checks, make);
}
