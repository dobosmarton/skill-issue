import { Schema } from "effect";
import type { Effect } from "effect";
import type { PlatformError } from "effect/PlatformError";

/** A repository could not be downloaded or read. The check is then incomplete, never passed. */
export class RepositoryUnavailable extends Schema.TaggedError<RepositoryUnavailable>()(
  "RepositoryUnavailable",
  { slug: Schema.String, reason: Schema.String }
) {
  override get message(): string {
    return `github.com/${this.slug}: ${this.reason}`;
  }
}

export type FromRepository<A> = Effect.Effect<A, RepositoryUnavailable>;
export type ReadingRepository<A> = Effect.fn.Return<A, RepositoryUnavailable>;

/** Files that cannot be hashed cannot be approved. */
export class UnreadableFiles extends Schema.TaggedError<UnreadableFiles>()("UnreadableFiles", {
  path: Schema.String,
  reason: Schema.String,
}) {
  override get message(): string {
    return `cannot read ${this.path}: ${this.reason}`;
  }
}

/** What can go wrong while reading a skill from this computer. */
export type ReadError = UnreadableFiles | PlatformError;
