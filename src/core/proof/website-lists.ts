import { Context, Effect, Exit, Layer } from "effect";
import type { FileSystem, Scope } from "effect";
import type { HttpClient } from "effect/http";
import type { Persistence } from "effect/persistence";
import type { PlatformError } from "effect/PlatformError";
import { compact } from "./company-name.ts";
import { readList } from "./list-file.ts";
import type { List } from "./list-file.ts";
import type { Positions } from "./rule.ts";
import { keepTranco, readTranco } from "./tranco.ts";
import { unansweredBy } from "./unanswered.ts";
import type { Unanswered } from "./unanswered.ts";

/** The names to look for, in letters and digits only. */
export type Wanted = Readonly<{
  /** The first part of a website, such as "stripe" for stripe.dev. */
  labels: ReadonlySet<string>;
  /** The whole website, such as "flyio" for fly.io. */
  whole: ReadonlySet<string>;
}>;

type Options = Readonly<{
  /** The Majestic list, which comes with the tool. */
  majesticFile: string;
  /** The Tranco list, where it comes with the tool as well. */
  trancoFile?: string;
  /** Otherwise it is downloaded, and kept here. */
  dir: string;
}>;
type Services = FileSystem.FileSystem | HttpClient.HttpClient | Persistence.Persistence;

const RELOAD_AFTER = "1 day";
const RETRY_AFTER = "1 minute";

/**
 * Looks through the whole list, which takes less time than building an index for one question.
 * This runs for a million websites, so it creates as little as possible for each of them.
 */
const findIn = (list: List, { labels, whole }: Wanted): Positions => {
  const wholeNames = [...whole];
  const isWanted = (website: string): boolean => {
    const written = website.slice(0, website.indexOf("."));
    const label = written.includes("-") ? written.replaceAll("-", "") : written;
    if (labels.has(label)) return true;
    return wholeNames.some((name) => name.startsWith(label) && name === compact(website));
  };
  const positions = new Map<string, number>();
  list.forEach((website, index) => {
    if (isWanted(website)) positions.set(website, index + 1);
  });
  return positions;
};

const make = Effect.fnUntraced(function* ({
  majesticFile,
  trancoFile,
  dir,
}: Options): Effect.fn.Return<WebsiteLists["Service"], PlatformError, Services | Scope.Scope> {
  const services = yield* Effect.context<FileSystem.FileSystem>();
  const majestic = readList(majesticFile).pipe(
    Effect.mapError(unansweredBy("Majestic")),
    Effect.provideContext(services)
  );
  const tranco =
    trancoFile === undefined
      ? yield* keepTranco(dir)
      : readTranco(trancoFile).pipe(Effect.provideContext(services));
  const lists = yield* Effect.all([majestic, tranco], { concurrency: "unbounded" }).pipe(
    Effect.cachedWithTTL((exit) => (Exit.isSuccess(exit) ? RELOAD_AFTER : RETRY_AFTER))
  );
  return {
    find: (wanted) => lists.pipe(Effect.map((all) => all.map((list) => findIn(list, wanted)))),
  };
});

/**
 * Two lists of well-known websites: Majestic counts links to a website, Tranco mostly its
 * visitors. Pushing a website up in both is harder than in one.
 */
export class WebsiteLists extends Context.Service<
  WebsiteLists,
  /** One answer per list. Without both lists there is no answer. */
  { readonly find: (wanted: Wanted) => Effect.Effect<readonly Positions[], Unanswered> }
>()("skill-issue/core/proof/WebsiteLists") {
  static readonly layer = (options: Options): Layer.Layer<WebsiteLists, PlatformError, Services> =>
    Layer.effect(WebsiteLists, make(options));
}
