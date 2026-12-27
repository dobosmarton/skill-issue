/** Rebuilds data/official-skills.json: the name and folder of every skill companies publish. */
import { join } from "node:path";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Console, Effect, FileSystem, Layer } from "effect";
import { RepositoryUnavailable } from "../src/core/errors.ts";
import { parseFrontmatter } from "../src/core/frontmatter.ts";
import { toFileMap } from "../src/core/git.ts";
import { Registry } from "../src/core/registry.ts";
import { Repositories } from "../src/core/repositories.ts";
import { isSkillFile, skillFolder } from "../src/core/skill-path.ts";

type SkillFolders = Readonly<Record<string, string>>;

const TARGET = join(import.meta.dirname, "..", "data", "official-skills.json");
const REPOSITORY_CONCURRENCY = 6;
/** Skills in these folders exist to test other skills. */
const TEST_FOLDER = /(^|\/)(tests?|fixtures|evals)\//;

const indexRepository = Effect.fnUntraced(function* (
  slug: string
): Effect.fn.Return<readonly [string, SkillFolders], RepositoryUnavailable, Repositories> {
  const repository = yield* (yield* Repositories).open(slug);
  const files = [...toFileMap(yield* repository.entries(""))];
  const skills = files.filter(([path]) => isSkillFile(path) && !TEST_FOLDER.test(path));
  const blobs = [...new Set(skills.map(([, blob]) => blob))];
  const { contents } = yield* repository.readFiles(blobs);
  if (contents.size < blobs.length) {
    return yield* new RepositoryUnavailable({ slug, reason: "some skills could not be read" });
  }
  const named = skills.flatMap(([path, blob]) => {
    const folder = skillFolder(path);
    const names = [
      folder.split("/").at(-1),
      parseFrontmatter(contents.get(blob)?.toString("utf8") ?? "").name,
    ];
    return names.flatMap((name) => (name ? [{ name: name.toLowerCase(), folder }] : []));
  });
  const sorted = named.toSorted((a, b) => a.name.localeCompare(b.name));
  yield* Console.log(`${slug}: ${skills.length} skills`);
  return [slug, Object.fromEntries(sorted.map(({ name, folder }) => [name, folder]))];
});

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const { publishers } = yield* Registry;
  const slugs = publishers.flatMap((publisher) => publisher.skillRepos);
  const index = yield* Effect.forEach(slugs, indexRepository, {
    concurrency: REPOSITORY_CONCURRENCY,
  });
  yield* fs.writeFileString(TARGET, `${JSON.stringify(Object.fromEntries(index), null, 1)}\n`);
});

const temporaryRepositories = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const cacheDir = yield* fs.makeTempDirectoryScoped({ prefix: "skill-issue-index-" });
    return Repositories.layer({ cacheDir });
  })
);

NodeRuntime.runMain(
  program.pipe(
    Effect.provide(Layer.mergeAll(Registry.layer, temporaryRepositories)),
    Effect.provide(NodeServices.layer)
  )
);
