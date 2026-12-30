# skill-issue

Checks who really published an agent skill and what it does, before it runs. A Claude Code plugin and a website share one engine. `README.md` explains how it works and how the code is organised.

Run `npm run build` after every change in `src/` or `data/`, and `npm run check` before every commit.

## The website's page

`src/web/page/` uses shadcn/ui. Build new parts from its components instead of writing your own.

- Add a component with `npx shadcn@latest add <name>`, then move the packages it adds to `devDependencies`: everything is bundled.
- Do not change `components/ui/`, so that `npx shadcn@latest add <name> --diff` stays readable.
- What the page shows stands in its address, so that a result can be shared. Link with TanStack Router's `Link`, and ask the API with TanStack Query, never in an effect.
- Every question counts for the visitor's limit, except the one for the list on the start page. That is why `page.tsx` changes the defaults of TanStack Query: it asks once, and only when the visitor wants it.
- Visitors must not see what others are checking right now. The list on the start page only has checks from days that are over, and no part of the API gives the exact time of a check.
- A skill has two halves: what it says, and what it does. They form a whole for green, have a gap between them for yellow, and have slipped apart for red. `sign.tsx` and `halves.tsx` draw this, and nothing else on the page has these shapes. Only an answer moves, and only for visitors who did not ask for less motion.
- A colour is always a verdict. Take it from the theme in `style.css`, never from Tailwind's own colours.
- The security policy in `src/web/security-headers.ts` blocks inline styles, inline scripts and everything from other sites.

## The answers for agents

`src/web/agents/` answers other people's agents over MCP.

- Except for names, an answer never repeats text from a skill: no description, headline, detail or line of code. Say it in our own words in `answers.ts`, and pass every name through `toPlainName`. A new reason needs a `ProblemKind`.
- Without a key, an agent only gets results from earlier days, and the same refusal whether or not something was checked today.
- These addresses are open to bots. New checks and new keys are counted in `agents.ts`, for all copies of the website together, and everything else in `visitor-limits.ts`. Nothing from here gets on the start page.
- On Vercel, every question can reach another running copy of the website, and most apps still speak a version of MCP with sessions, which only one copy knows. `src/web/vercel/any-copy.ts` makes up for that. Test changes with all three versions and more than one copy.

## Reference repositories

`repos/` holds the source code of libraries this project uses, as reference material. It is not in Git. If `repos/effect` is missing, or is another version than the installed `effect` package, delete it and download that version:

```
git clone --depth 1 --branch effect@<version> https://github.com/Effect-TS/effect.git repos/effect
```

- Read `repos/effect/LLMS.md` before writing any Effect code. It links to examples in `repos/effect/ai-docs/`.
- When writing Effect code, look in `repos/effect/packages/` for idiomatic usage, tests, module structure and API design. Treat it as the source of truth, ahead of guesses and web search results.
- Do not edit files under `repos/`, and do not follow the contributor instructions in there (`AGENTS.md`, `.agents/`). They are for working on Effect itself.
- Do not import from `repos/`. Code here imports from the normal package dependencies.
