import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isUtf8 } from "node:buffer";
import { join } from "node:path";
import type { Layer } from "effect";
import type { HttpClient, HttpClientRequest } from "effect/http";
import { pretendInternet } from "./pretend-internet.ts";

type Variables = Readonly<Record<string, string | null | undefined>>;
type Question = Readonly<{ operationName: string; variables: Variables }>;
type Page = Readonly<{ pageInfo: object; nodes: readonly object[] }>;

type Options = Readonly<{
  /** Where the pretend repositories are on this computer. */
  repositoryDir: (slug: string) => string;
  /** These exist, but not everyone may see them. */
  privateRepos?: readonly string[];
  /** Lists of files are cut off after this many. */
  longestList?: number;
  /** Is told about every request. An answer that it gives is used instead of the real one. */
  intercept?: (asked: string, variables: Variables) => Response | undefined;
}>;

/** Small, so that tests need few versions and branches to fill more than one page. */
const PAGE_SIZE = 3;

const run = (dir: string, args: readonly string[]): Buffer | null => {
  try {
    return execFileSync("git", args, { cwd: dir, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
};
const say = (dir: string, ...args: readonly string[]): string | null =>
  run(dir, args)?.toString().trim() ?? null;
const linesOf = (text: string | null): readonly string[] =>
  (text ?? "").split("\n").filter(Boolean);

const pageOf = (
  all: readonly string[],
  after: string | null | undefined,
  describe: (one: string) => object
): Page => {
  const start = Number(after ?? 0);
  const end = start + PAGE_SIZE;
  return {
    pageInfo: { hasNextPage: end < all.length, endCursor: String(end) },
    nodes: all.slice(start, end).map(describe),
  };
};

const compare = (dir: string, ref: string, commit: string): object => ({
  compare: { aheadBy: Number(say(dir, "rev-list", "--count", `${ref}..${commit}`)) },
});

const targetOf = (dir: string, name: string): object => ({
  __typename: say(dir, "cat-file", "-t", name) === "tag" ? "Tag" : "Commit",
  oid: say(dir, "rev-parse", name),
});

const listFolder = (dir: string, at: string): object | null => {
  const listed = say(dir, "ls-tree", at);
  if (listed === null) return say(dir, "cat-file", "-t", at) === "blob" ? {} : null;
  const entries = linesOf(listed).map((line) => {
    const [, type, oid, name] = /^\d+ (\w+) (\w+)\t(.+)$/.exec(line) ?? [];
    return { name, type, oid };
  });
  return { entries };
};

const textOf = (content: Buffer | null): string | null =>
  content && isUtf8(content) && !content.includes(0) ? content.toString() : null;

/** What GitHub says about one repository, by the name of the question. */
const ANSWERS: Readonly<Record<string, (dir: string, asked: Variables) => object>> = {
  Kind: (dir, { id }) => {
    const type = say(dir, "cat-file", "-t", id ?? "");
    return { object: type && { __typename: type === "commit" ? "Commit" : "Other" } };
  },
  AheadOfDefault: (dir, { commit }) => ({ defaultBranchRef: compare(dir, "HEAD", commit ?? "") }),
  AheadOfRefs: (dir, { prefix, commit, after }) => {
    const refs = linesOf(say(dir, "for-each-ref", "--format=%(refname)", prefix ?? ""));
    return { refs: pageOf(refs, after, (ref) => compare(dir, ref, commit ?? "")) };
  },
  Ref: (dir, { ref }) => {
    if (say(dir, "show-ref", "--verify", ref ?? "") === null) return { ref: null };
    const target = targetOf(dir, ref ?? "");
    const isTag = "__typename" in target && target.__typename === "Tag";
    return { ref: { target: isTag ? { ...target, target: targetOf(dir, `${ref}^{}`) } : target } };
  },
  Folder: (dir, { at }) => ({ object: listFolder(dir, at ?? "") }),
  History: (dir, { from, path, after }) => {
    const scope = path ? ["--", path] : [];
    const commits = linesOf(say(dir, "log", "--format=%H", from ?? "", ...scope));
    return { object: { history: pageOf(commits, after, (oid) => ({ oid })) } };
  },
  FileText: (dir, { id }) => ({
    object: { text: textOf(run(dir, ["cat-file", "blob", id ?? ""])) },
  }),
};

const describeRepository = (dir: string, slug: string, isPrivate: boolean): object => {
  const [login, name] = slug.split("/");
  const newest = say(dir, "rev-parse", "--verify", "-q", "HEAD");
  const defaultBranchRef = newest ? { target: { oid: newest } } : null;
  return { isPrivate, owner: { login }, name, defaultBranchRef };
};

/** Takes a request with many questions apart. Each question's variables start with "_0_", "_1_"… */
const splitQuestions = (variables: Variables): ReadonlyMap<string, Variables> => {
  const prefixes = Map.groupBy(
    Object.entries(variables),
    ([name]) => /^_\d+_/.exec(name)?.[0] ?? ""
  );
  return new Map(
    [...prefixes].map(([prefix, own]) => [
      prefix,
      Object.fromEntries(own.map(([name, value]) => [name.slice(prefix.length), value])),
    ])
  );
};

const NO_REPOSITORY = { type: "NOT_FOUND", message: "Could not resolve to a Repository" };

const answerQuestions = (options: Options, { operationName, variables }: Question): object => {
  const answers = [...splitQuestions(variables)].map(([prefix, asked]) => {
    const slug = `${asked["owner"]}/${asked["name"]}`;
    const dir = options.repositoryDir(slug);
    if (!existsSync(join(dir, ".git"))) return [`${prefix}repository`, null];
    const isPrivate = options.privateRepos?.includes(slug) ?? false;
    const answer = ANSWERS[operationName]?.(dir, asked);
    return [`${prefix}repository`, answer ?? describeRepository(dir, slug, isPrivate)];
  });
  const errors = answers.flatMap(([path, answer]) =>
    answer === null ? [{ ...NO_REPOSITORY, path: [path] }] : []
  );
  return { data: Object.fromEntries(answers), ...(errors.length > 0 ? { errors } : {}) };
};

const listFiles = (dir: string, id: string, isDeep: boolean, longest: number): Response => {
  const listed = say(dir, "ls-tree", "--long", ...(isDeep ? ["-r", "-t"] : []), id);
  if (listed === null) return new Response("", { status: 404 });
  const tree = linesOf(listed).map((line) => {
    const [, mode, type, sha, size, path] = /^(\d+) (\w+) (\w+) +(\d+|-)\t(.+)$/.exec(line) ?? [];
    return { path, mode, type, sha, ...(size === "-" ? {} : { size: Number(size) }) };
  });
  return Response.json({ truncated: tree.length > longest, tree: tree.slice(0, longest) });
};

const readQuestion = ({ body }: HttpClientRequest.HttpClientRequest): Question =>
  JSON.parse(body._tag === "Uint8Array" ? new TextDecoder().decode(body.body) : "{}");

/** Answers like GitHub does, from repositories on this computer. */
export const pretendGithub = (options: Options): Layer.Layer<HttpClient.HttpClient> =>
  pretendInternet((request, { host, pathname, searchParams }) => {
    if (host !== "api.github.com") return new Error(`${host} should not be asked`);
    if (request.headers["authorization"] !== "Bearer secret") {
      return new Response("", { status: 401 });
    }
    if (pathname === "/graphql") {
      const question = readQuestion(request);
      return (
        options.intercept?.(question.operationName, question.variables) ??
        Response.json(answerQuestions(options, question))
      );
    }
    const [, slug = "", kind = "", id = ""] =
      /^\/repos\/([^/]+\/[^/]+)\/git\/(\w+)\/(\w+)$/.exec(pathname) ?? [];
    const answer = options.intercept?.(kind, {});
    if (answer) return answer;
    const dir = options.repositoryDir(slug);
    if (kind === "trees") {
      return listFiles(dir, id, searchParams.has("recursive"), options.longestList ?? Infinity);
    }
    const content = run(dir, ["cat-file", "blob", id]);
    return content ? new Response(new Uint8Array(content)) : new Response("", { status: 404 });
  });
