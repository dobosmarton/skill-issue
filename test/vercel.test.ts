import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { ConfigProvider, Effect, Layer, Option, Schema } from "effect";
import { Found } from "../src/web/api.ts";
import type { Choice } from "../src/web/api.ts";
import { publicSettings } from "../src/web/settings.ts";
import { vercelFunction } from "../src/web/vercel/function.ts";
import { memoryLimiter } from "../src/web/visitor-limits.ts";
import { createWorld, inFolder, skill } from "./fixture.ts";
import type { World } from "./fixture.ts";
import { checksIn, loseFiles } from "./website-fixture.ts";

const FINDS_ALLOWED = 40;

type Ask = (path: string, query: Record<string, string>, visitor?: string) => Promise<Response>;

const start = (world: World): Ask => {
  const { fetch } = vercelFunction(checksIn(world).pipe(Layer.provideMerge(memoryLimiter)));
  return (path, query, visitor = "203.0.113.7") =>
    fetch(
      new Request(`https://skill-issue.example/api/${path}?${new URLSearchParams(query)}`, {
        headers: { "x-forwarded-for": visitor },
      })
    );
};

const onlyChoice = async (ask: Ask, link: string): Promise<Choice> => {
  const found = Schema.decodeUnknownSync(Found)(await (await ask("find", { link })).json());
  const [choice] = found._tag === "Repository" ? found.choices : [];
  return choice ?? assert.fail("it does not lead to a skill");
};

const checkOnly = async (ask: Ask, link: string): Promise<Response> => {
  const { repo, commit, folder, kind } = await onlyChoice(ask, link);
  return ask("check", { repo, commit, folder, kind });
};

const NOTES = inFolder("skills/notes", {
  "SKILL.md": skill("notes"),
  "guide.md": "Write short notes.\n",
});

/** For how many seconds Vercel may give this answer to others. */
const sharedFor = ({ headers }: Response): string | null => headers.get("vercel-cdn-cache-control");

it("vercel: one visitor cannot ask without limit, and does not use up what others may ask", async () => {
  const ask = start(createWorld());
  const statusFor = async (visitor: string): Promise<number> =>
    (await ask("find", { link: "no link" }, visitor)).status;
  const statuses = await Promise.all(
    Array.from({ length: FINDS_ALLOWED }, () => statusFor("203.0.113.7"))
  );
  assert.deepEqual(new Set(statuses), new Set([422]));
  assert.equal(await statusFor("203.0.113.7"), 429);
  assert.equal(await statusFor("203.0.113.8"), 422);
});

it("vercel: a report is shared with everyone for ten minutes", async () => {
  const world = createWorld();
  world.publish("someone/skills", NOTES);
  const response = await checkOnly(start(world), "someone/skills");
  assert.equal(response.status, 200);
  assert.equal(sharedFor(response), "max-age=600");
});

it("vercel: a report on a skill that could not be fully read is tried again sooner", async () => {
  const world = createWorld();
  world.publish("someone/skills", NOTES);
  loseFiles(world, "someone/skills", ["skills/notes/guide.md"]);
  assert.equal(sharedFor(await checkOnly(start(world), "someone/skills")), "max-age=60");
});

it("vercel: the list of what was checked earlier is shared for ten minutes", async () => {
  const response = await start(createWorld())("earlier", {});
  assert.deepEqual(await response.json(), []);
  assert.equal(sharedFor(response), "max-age=600");
});

it("vercel: a problem is not shared", async () => {
  const target = { repo: "someone/none", commit: "a".repeat(40), folder: "", kind: "skill" };
  const response = await start(createWorld())("check", target);
  assert.equal(response.status, 422);
  assert.equal(sharedFor(response), null);
});

const DATABASE = "https://some-name.upstash.io";

it.effect.each([
  { storage: "no database", env: {}, url: null },
  {
    storage: "the database that Vercel adds",
    env: { KV_REST_API_URL: DATABASE, KV_REST_API_TOKEN: "b" },
    url: DATABASE,
  },
])("vercel: the website starts with $storage", ({ env, url }) =>
  Effect.gen(function* () {
    const provider = ConfigProvider.fromEnv({ env: { GITHUB_TOKEN: "a", ...env } });
    const { database } = yield* publicSettings.parse(provider);
    assert.equal(Option.getOrNull(database)?.url ?? null, url);
  })
);

it.effect.each([
  { without: "a GitHub token", env: {} },
  { without: "a filled in GitHub token", env: { GITHUB_TOKEN: "" } },
])("vercel: the website does not start without $without", ({ env }) =>
  Effect.gen(function* () {
    const provider = ConfigProvider.fromEnv({ env });
    const { _tag } = yield* publicSettings.parse(provider).pipe(Effect.flip);
    assert.equal(_tag, "ConfigError");
  })
);
