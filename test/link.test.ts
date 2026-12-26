import assert from "node:assert/strict";
import { it } from "vitest";
import { parseLink } from "../src/web/link.ts";
import type { Link } from "../src/web/link.ts";

const inRepository = (slug: string, address = "", names: readonly string[] = []): Link => ({
  kind: "repository",
  slug,
  address,
  names,
});

const LINKS: readonly (readonly [string, Link | null])[] = [
  ["https://github.com/acme/skills", inRepository("acme/skills")],
  ["  github.com/acme/skills/  ", inRepository("acme/skills")],
  ["https://www.github.com/acme/skills.git", inRepository("acme/skills")],
  ["acme/skills", inRepository("acme/skills")],
  ["https://github.com/acme/skills/tree/main/a/b", inRepository("acme/skills", "main/a/b")],
  ["https://github.com/acme/skills/tree/main/a%20b", inRepository("acme/skills", "main/a b")],
  [
    "https://github.com/acme/skills/blob/v1/a/SKILL.md?plain=1#L3",
    inRepository("acme/skills", "v1/a/SKILL.md"),
  ],
  ["https://github.com/acme/skills/issues/4", inRepository("acme/skills")],
  [
    "https://raw.githubusercontent.com/acme/skills/refs/heads/main/a/SKILL.md",
    inRepository("acme/skills", "main/a/SKILL.md"),
  ],
  ["https://skills.sh/acme/skills/deploy", inRepository("acme/skills", "", ["deploy"])],
  ["npx skills add acme/skills --skill deploy", inRepository("acme/skills", "", ["deploy"])],
  [
    "npx -y skills add https://github.com/acme/skills/tree/main/a",
    inRepository("acme/skills", "main/a"),
  ],
  ["acme-kit.surge.sh", { kind: "website", source: "acme-kit.surge.sh" }],
  ["https://github.com", null],
  ["https://localhost:3000/acme/skills", null],
  ["two words", null],
  ["", null],
];

it.each(LINKS)("%j is understood", (pasted, expected) => {
  assert.deepEqual(parseLink(pasted), expected);
});
