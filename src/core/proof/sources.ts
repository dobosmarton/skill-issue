import { Effect } from "effect";
import { HostNames } from "./host-names.ts";
import { McpRegistry } from "./mcp-registry.ts";
import { vouchesFor } from "./rule.ts";
import type { Question, Tie } from "./rule.ts";
import type { Survey } from "./survey.ts";
import type { Unanswered } from "./unanswered.ts";
import { WebPages } from "./web-pages.ts";
import type { Page } from "./web-pages.ts";
import { frontPageOf, isNamedAfter, isShared, plainHostOf, websiteOf } from "./website.ts";

/** Looks in one place for ties between the account and a website. */
export type Source = (
  question: Question,
  survey: Survey
) => Effect.Effect<readonly Tie[], Unanswered, HostNames | McpRegistry | WebPages>;

type PageOf = Readonly<{ website: string; foundOn: Tie["foundOn"]; url: string }>;

const SKILL_INDEX = ".well-known/agent-skills/index.json";
/** Only the owner of a website fills these. Any other subdomain can belong to a customer. */
const OWN_SUBDOMAINS = ["docs", "developers", "developer", "dev"];
const OWN_FILES = ["llms.txt", SKILL_INDEX];
/** Gives everyone a name under its own, such as "someone.smithery.ai". */
const NAMES_FOR_OTHERS = new Set(["smithery.ai"]);
/** Nobody has this subdomain. If it answers, the website answers for every name. */
const MADE_UP = "zq8x7k2p9w";

const tiesIn = (question: Question, from: PageOf, page: Page | null): readonly Tie[] => {
  const links = page?.links ?? {};
  const isLinked = (links[question.account.login.toLowerCase()] ?? 0) > 0;
  return isLinked ? [{ ...from, isProof: vouchesFor(question, links) }] : [];
};

/** Many of these pages are only guesses, so a silent one counts like one that is not there. */
const readPages = Effect.fnUntraced(function* (
  question: Question,
  pages: readonly PageOf[]
): Effect.fn.Return<readonly Tie[], never, WebPages> {
  const { tryOpen } = yield* WebPages;
  const ties = yield* Effect.forEach(
    pages,
    (one) =>
      tryOpen(one.url).pipe(
        Effect.orElseSucceed(() => null),
        Effect.map((page) => tiesIn(question, one, page))
      ),
    { concurrency: "unbounded" }
  );
  return ties.flat();
});

/** GitHub's own mark. It is set through the website's DNS, so it counts for the whole website. */
const fromGitHub: Source = ({ account: { homepage, isWebsiteProven } }) => {
  const website = websiteOf(plainHostOf(homepage));
  const isProven = isWebsiteProven && website !== null;
  return Effect.succeed(isProven ? [{ website, foundOn: "GitHub", isProof: true }] : []);
};

const fromFrontPages: Source = (question, { websites, frontPages }) =>
  Effect.succeed(
    websites.flatMap((website) => {
      const from: PageOf = { website, foundOn: "front page", url: frontPageOf(website) };
      return tiesIn(question, from, frontPages.get(website) ?? null);
    })
  );

/** Names there are written backwards: "com.notion/mcp" belongs to notion.com. */
const websiteInName = (name: string): string | null =>
  websiteOf((name.split("/")[0] ?? "").split(".").toReversed().join("."));

const fromMcpRegistry: Source = Effect.fnUntraced(function* ({ company, account }) {
  const entries = yield* (yield* McpRegistry).find(company.short);
  const login = account.login.toLowerCase();
  const websites = entries
    .filter((entry) => entry.account === login)
    .flatMap(({ name }) => websiteInName(name) ?? [])
    .filter((website) => !isShared(website) && !NAMES_FOR_OTHERS.has(website));
  return websites.map((website): Tie => ({ website, foundOn: "MCP Registry", isProof: true }));
});

const fromOwnPages: Source = (question, { unrivalled }) =>
  readPages(
    question,
    unrivalled.flatMap((website) => {
      const subdomains = OWN_SUBDOMAINS.map((name) => frontPageOf(`${name}.${website}`));
      const files = OWN_FILES.map((file) => frontPageOf(website) + file);
      return [...subdomains, ...files].map((url): PageOf => ({
        website,
        foundOn: "own page",
        url,
      }));
    })
  );

/** The folder in an address, if there is exactly one: "oss" for "example.com/oss". */
const folderIn = (address: string): readonly string[] => {
  const url = URL.parse(address.includes("://") ? address : `https://${address}`);
  const folders = (url?.pathname ?? "").split("/").filter(Boolean);
  return folders.length === 1 ? folders : [];
};

/**
 * The account's website is a part of the company's website, such as "ai.example.com", and links
 * back. That says nothing where every customer gets such a part.
 */
const fromSection: Source = Effect.fnUntraced(function* (question) {
  const { company, account } = question;
  const host = plainHostOf(account.homepage);
  const website = websiteOf(host);
  if (host === null || website === null || host === website) return [];
  if (isShared(website) || !isNamedAfter(company, website)) return [];
  if (yield* (yield* HostNames).hasAddress(`${MADE_UP}.${website}`)) return [];
  const paths = ["", ...OWN_FILES, ...folderIn(account.homepage ?? "")];
  return yield* readPages(
    question,
    paths.map((path) => ({ website, foundOn: "section", url: frontPageOf(host) + path }))
  );
});

/** Asked in this order until one of them settles it. To add a source, add one line here. */
export const SOURCES: readonly Source[] = [
  fromGitHub,
  fromFrontPages,
  fromMcpRegistry,
  fromOwnPages,
  fromSection,
];
