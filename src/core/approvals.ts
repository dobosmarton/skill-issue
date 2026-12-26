import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { Clock, Context, DateTime, Effect, FileSystem, Layer, Option, Schema } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { Assessment } from "./assessment.ts";

const ApprovalSource = Schema.Literals(["verified", "user", "existing"]);
export type ApprovalSource = typeof ApprovalSource.Type;

const Approval = Schema.Struct({
  label: Schema.String,
  source: ApprovalSource,
  at: Schema.String,
});
const AlwaysApproved = Schema.Struct({
  label: Schema.String,
  path: Schema.String,
  at: Schema.String,
});
const SavedResult = Schema.Struct({ assessment: Assessment, at: Schema.Number });
const Setup = Schema.Struct({ report: Schema.String, shown: Schema.Boolean });

const RESULT_LIFETIME_MS = 10 * 60_000;
const SETUP_KEY = "done";

type Kind = "approved" | "always" | "results" | "setup";
type Saved = Effect.Effect<void, PlatformError>;

type Store = Readonly<{
  /** A missing or damaged record reads as none, which always means "not approved". */
  read: <S extends Schema.ConstraintDecoder<unknown>>(
    schema: S,
    kind: Kind,
    key: string
  ) => Effect.Effect<Option.Option<S["Type"]>>;
  write: (kind: Kind, key: string, value: object) => Saved;
}>;

const pathKey = (path: string): string => createHash("sha256").update(path).digest("hex");
const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));

/** One small JSON file per record, replaced in a single step so no reader sees half of it. */
const openStore = (dir: string, fs: FileSystem.FileSystem): Store => {
  const fileFor = (kind: Kind, key: string): string => join(dir, kind, `${key}.json`);
  return {
    read: (schema, kind, key) =>
      fs
        .readFileString(fileFor(kind, key))
        .pipe(
          Effect.option,
          Effect.map(Option.flatMap(Schema.decodeUnknownOption(Schema.fromJsonString(schema))))
        ),
    write: Effect.fnUntraced(function* (kind, key, value) {
      const temporary = `${fileFor(kind, key)}.${randomUUID()}`;
      yield* fs.makeDirectory(join(dir, kind), { recursive: true });
      yield* fs.writeFileString(temporary, JSON.stringify(value));
      yield* fs.rename(temporary, fileFor(kind, key));
    }),
  };
};

const make = Effect.fnUntraced(function* (
  dir: string
): Effect.fn.Return<Approvals["Service"], never, FileSystem.FileSystem> {
  const { read, write } = openStore(dir, yield* FileSystem.FileSystem);
  return {
    isApproved: Effect.fnUntraced(function* (fingerprint, path) {
      if (Option.isSome(yield* read(Approval, "approved", fingerprint))) return true;
      const always = yield* read(AlwaysApproved, "always", pathKey(path));
      return Option.exists(always, (record) => record.path === path);
    }),
    approve: Effect.fnUntraced(function* (fingerprint, label, source) {
      const record: typeof Approval.Type = { label, source, at: yield* now };
      yield* write("approved", fingerprint, record);
    }),
    alwaysApprove: Effect.fnUntraced(function* (path, label) {
      const record: typeof AlwaysApproved.Type = { label, path, at: yield* now };
      yield* write("always", pathKey(path), record);
    }),
    lastResult: Effect.fnUntraced(function* (fingerprint) {
      const saved = yield* read(SavedResult, "results", fingerprint);
      const oldest = (yield* Clock.currentTimeMillis) - RESULT_LIFETIME_MS;
      return saved.pipe(
        Option.filter((result) => result.at >= oldest),
        Option.map((result) => result.assessment)
      );
    }),
    saveResult: Effect.fnUntraced(function* (fingerprint, assessment) {
      const record: typeof SavedResult.Type = { assessment, at: yield* Clock.currentTimeMillis };
      yield* write("results", fingerprint, record);
    }),
    isSetUp: read(Setup, "setup", SETUP_KEY).pipe(Effect.map(Option.isSome)),
    markSetUp: (report) => write("setup", SETUP_KEY, { report, shown: false }),
    takeSetupReport: Effect.gen(function* () {
      const setup = yield* read(Setup, "setup", SETUP_KEY);
      const unseen = Option.filter(setup, ({ shown }) => !shown);
      if (Option.isSome(unseen)) {
        yield* write("setup", SETUP_KEY, { ...unseen.value, shown: true });
      }
      return Option.map(unseen, ({ report }) => report);
    }),
  };
});

/**
 * What the user has approved. Every record is its own file, so checks running at the same time
 * cannot overwrite each other.
 */
export class Approvals extends Context.Service<
  Approvals,
  {
    readonly isApproved: (fingerprint: string, path: string) => Effect.Effect<boolean>;
    readonly approve: (fingerprint: string, label: string, source: ApprovalSource) => Saved;
    /** For skills the user is writing: approves the folder whatever it contains. */
    readonly alwaysApprove: (path: string, label: string) => Saved;
    /** The result the user was last shown for exactly these files. */
    readonly lastResult: (fingerprint: string) => Effect.Effect<Option.Option<Assessment>>;
    readonly saveResult: (fingerprint: string, assessment: Assessment) => Saved;
    readonly isSetUp: Effect.Effect<boolean>;
    readonly markSetUp: (report: string) => Saved;
    /** Returns the setup report once, then never again. */
    readonly takeSetupReport: Effect.Effect<Option.Option<string>, PlatformError>;
  }
>()("skill-issue/core/Approvals") {
  static readonly layer = (dir: string): Layer.Layer<Approvals, never, FileSystem.FileSystem> =>
    Layer.effect(Approvals, make(dir));
}
