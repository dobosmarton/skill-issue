import { Effect } from "effect";
import type { FileSystem } from "effect";
import { answersIn } from "./outside-world.ts";
import { forgetExpired } from "./proof/forget-expired.ts";
import { WebsiteLists } from "./proof/website-lists.ts";

const NO_NAMES = { labels: new Set<string>(), whole: new Set<string>() };

/**
 * Does the slow work before anyone waits for it: downloads the monthly list of websites when it is
 * due, and cleans up old answers. A check also works without this, only slower.
 */
export const prepare = Effect.fnUntraced(function* (
  dir: string
): Effect.fn.Return<void, never, WebsiteLists | FileSystem.FileSystem> {
  const { find } = yield* WebsiteLists;
  yield* Effect.all([find(NO_NAMES), forgetExpired(answersIn(dir))], {
    concurrency: "unbounded",
    mode: "result",
    discard: true,
  });
});
