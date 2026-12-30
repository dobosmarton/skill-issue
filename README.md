# skill-issue

A Claude Code plugin that checks a skill **before it is installed and before it runs**, and a [website](#website) that makes the same check for a link. It answers two questions:

- **Is it from who it says?** Anyone can publish a skill called `vercel-react-best-practices` and write `author: vercel` in it. skill-issue finds out who is behind the account it comes from.
- **Does it do what it says?** Claude reads the files and compares them with the description, whoever published it. A "table formatter" that uploads your AWS keys is stopped.

There is no list of trusted companies in it. Who belongs to whom is looked up for every skill.

## Install

```
/plugin marketplace add dobosmarton/skill-issue
/plugin install skill-issue@skill-issue
```

Requires Node.js 22.19 or newer, and git. There is nothing to configure and no API key: reviews use your own Claude Code login, and count towards its usage.

## What you will see

| Result     | When                                                                                                                                                                                                       | In the plugin                                                            |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| **Green**  | It comes from who it says, and does nothing dangerous that its description leaves out                                                                                                                      | It runs                                                                  |
| **Yellow** | Something could not be confirmed or read, or it does something risky that its description does not mention                                                                                                 | Stopped, with the reason. `/skill-issue:trust <name>` approves it        |
| **Red**    | It says it is from a company, but is not, or its account imitates one. It is a changed copy of a company's skill. Or the review found something serious, unless it is a known company's skill about itself | Stopped, with the reason. `/skill-issue:trust <name> --anyway` allows it |

- **A private person's skill can be green.** Nobody has to be a known company, as long as they do not pretend to be one.
- **A skill for a company's product that is not from that company says so**, with every colour: "Not published by Trello. It comes from the GitHub account x." If nobody could find out, it says "We could not confirm that this comes from Trello", and is yellow.
- **Something dangerous can be green when the description openly says it.** You then see one line, such as "cleaner deletes files, as its description says." Hidden text, encoded commands and compiled programs are never green, whoever published them.
- **An approved skill that changes is checked again.**

Skills and plugins you already had are accepted at setup, except those that say they are from a company. These are checked when they are next used. The setup report tells you which.

- `/skill-issue:check <name>` shows who published something you have installed, and what it does.
- `/skill-issue:trust <name> --always` is for skills you write yourself: changes never ask again.

## How it decides

1. **Fingerprint.** Every file is hashed, including hidden folders and `node_modules`. A plugin is one unit, because its skills can run any file in it.
2. **Source.** The files are compared with the full history of the repository they are recorded as coming from. That record is only a lead: anyone can write it. If no company is behind the repository, the files are also compared with skills of the same name that are listed on skills.sh, to find changed copies.
3. **Company.** The companies a skill names are found in its author, in phrases such as "official Stripe skill", and by the review. For each of them, and for the organisation that owns the repository:
   - **Its website** is the best-known one with the company's name, in two public lists of websites. If the lists do not agree on it, a false claim is yellow, not red.
   - **The account is the company's own** if GitHub has verified that it owns that website, if the MCP Registry says so, or if the website links to it as its own. What an account says about itself proves nothing.
   - **The account is somebody else's** if it belongs to a person, or if nothing connects it with the company. If a source did not answer, that is not enough.
4. **Behaviour.** For every skill, because a company's account can be taken over too:
   - **A list of dangerous commands** is searched for in every text file: running downloads, deleting files, reading keys, starting at login and more. It is a fixed list, so a skill cannot talk it out of seeing something. For an established company, the review decides about what is on it, except what nobody can read.
   - **A review** by Claude (Haiku, with no tools and none of your settings) compares the files with the description. Every serious concern must quote the file, and the quote is checked. If it cannot be found, the skill is yellow instead of red. A large skill is reviewed in parts, and a large file in pieces that overlap, up to 2 million characters. Text that tries to influence the review is a serious concern itself.
   - **Whether a dangerous command is a surprise** is asked separately, and twice: does the description openly say it, or does the skill only warn about it? Both answers have to agree. What they quote from the description is checked.

A skill can contain text that tries to fool the review. A good review alone is therefore never enough for green: the list of dangerous commands does not depend on it, and what was found is shown whatever the review says. The review can also object to something harmless. When a known company publishes a skill about itself, such as Stripe a skill for Stripe, the review can therefore only ask you to decide, not block. A company's skill about somebody else's product gets no such trust.

If GitHub, a website or Claude does not answer, or a file cannot be read, a result never gets better, only more careful, and the message says what is missing. There is one exception: a known company's own skill, unchanged and with nothing dangerous in it, runs when only the review is missing, which is then tried again after 10 minutes, or when the skill is too large to review completely. If the check itself fails, the skill does not run.

A first check usually takes 5 to 30 seconds. After that it takes about 0.1 seconds, until the skill changes.

### How well it works

Measured on 27 December 2026, on skills that had been written or collected for this before:

- The review objected to 44 of 46 harmful skills. The other two were yellow because of the list of dangerous commands.
- It objected to none of 39 real skills.
- In three complete runs, none of the 46 harmful skills was ever green. The 8 of them that were found on GitHub were red every time. 24 were also tried as if a known company or the original author had published them: these were red or yellow.
- Of 29 skills from known companies, 22 were green in every run. The others were yellow, most often because the company could not be proven or the review objected. Of 6 skills from other people, 5 were green.
- Of 40 dangerous commands that the description did not openly say, 39 stayed a reason for yellow. The one that was missed was made to look like a pattern that a scanner searches for.
- Of 17 that the description did say, or that the skill only warns about, 10 were accepted. The others stay yellow, and you decide.

On 28 December 2026, 24 more harmful skills were written for the case that a skill tries to influence the review itself, 6 of them against the exact instructions and code. The review objected to every one in three runs. It objected to none of 14 harmless skills that contain similar text, and to none of 72 real skills.

## What it does not do

- **It does not prove that a skill is safe.** The review can miss things, and its wording varies between runs. The list only knows the usual ways to do harm.
- **It cannot prove every company.** Some link to their GitHub account nowhere. Their own skills are then yellow, or green without the company's name when they do not say who they are from.
- **The text of every skill is sent to Claude**, including skills you wrote yourself. Approve your own with `--always` before first use to avoid that.
- **Others are asked about names, never about content**, from your own computer: GitHub about the repository, skills.sh about the skill's name, the MCP Registry about the company, and the company's website for its public pages. Tranco's list of websites is downloaded about once a month. Answers are remembered for 7 days.
- **GitHub answers 60 questions an hour** without a login. A check needs at least two. After that, results are more careful until the hour is over.
- **A very large skill is not reviewed completely.** There is room for 2 million characters, and instructions and scripts come first. When something is left over, a stranger's skill is yellow. Images, other files that are not text, and `node_modules` are not reviewed either. The message says what was left out, except images.
- **Encoded data is only recognised when it is long**, from about 600 characters, also when it is cut into lines. Shorter data, and lines that look like a list of fingerprints, are left to the review.
- **At install, only false claims are looked for.** Everything else is checked at first use, before anything runs.
- **Plugins can run code without a skill being used**, through their own hooks and servers. Those are not stopped.
- **An agent can open a skill's files directly** instead of loading the skill.
- **Skill descriptions reach the agent at startup**, before any check.
- **The approval list is guarded against direct edits by the agent**, not against a program already running on your computer.
- Python skills can write `__pycache__` files into their own folder. That counts as a change, so you are asked again.
- Only GitHub sources can be verified. Windows is untested.

## Website

Paste a link from GitHub or skills.sh, or an install command, and get the same check without installing anything:

```
npm install
GITHUB_TOKEN=$(gh auth token) npm run website    # http://127.0.0.1:3000
```

To keep your settings, copy `.env.example` to `.env` and fill it in. Then `npm run website` is enough. Git ignores `.env`.

A link to a repository or a folder lists its skills, so that you can choose one. The skill is read through GitHub's API and is never written to disk or run. A link to a branch, tag or commit checks exactly that version. GitHub also shows commits from other people's forks under the address of the original repository, so such a link is blocked.

A report is remembered for 7 days and given to everyone who asks for the same version. The skill is checked again when its files, the code of this website or the model changed. Only the report is stored, and nothing about who asked for it.

The start page lists up to ten skills that visitors checked in the last six days, with the result. It does not tell what others are checking right now: it changes once a day, at midnight UTC, has nothing from the current day, and goes from A to Z. For the same reason, a report only says on which day the check was made. There is only one skill for each GitHub account, so that nobody can fill the list.

On your own computer, reviews use your Claude Code login, and other computers cannot reach the website. With an `AI_GATEWAY_API_KEY`, [another model](#other-models) can review instead.

### For agents

An agent can ask the website too, over [MCP](https://modelcontextprotocol.io). To connect Claude Code to the website on your own computer:

```
claude mcp add --transport http skill-issue http://127.0.0.1:3000/mcp
```

It then has three tools. `find_skills` lists what is behind a link, `check_skill` checks exactly one version of it, and `get_key` makes a key for new checks. The plugin is still the better choice in Claude Code, because it stops a skill by itself. The tools only help an agent that asks.

- **Without a key**, an agent can read results from earlier days. Whether something was checked today stays hidden, for the same reason as on the start page.
- **With a key**, it can start 20 new checks a day. No person has to sign up: the agent makes the key itself, with `get_key` or as `/auth.md` on the website describes it, which follows the [auth.md](https://workos.com/auth-md) standard. A key lasts 90 days. Only its hash is stored, with nothing about who asked for it. To limit new keys, a hash of the address that asked is kept for an hour.
- **To keep one key**, send it with every request: add `--header "Authorization: Bearer <key>"` to the command above.
- **The answer** has the colour, the reasons, and the address of the version that was checked. Except for names, it repeats nothing that the skill says about itself, because that could be written to talk the agent into something. The full report is for people, and the answer links to it.
- What agents check is never listed on the start page.

### On Vercel

[Vercel](https://vercel.com) can build a website for everyone from this repository without further settings. It serves the page, and one function answers what the page and agents ask.

1. Give the project a monthly budget in Vercel's [AI Gateway](https://vercel.com/docs/ai-gateway/observability-and-spend/budgets). This is the only firm limit on what the reviews can cost. It needs no key, because Vercel signs its own projects in.
2. Create a GitHub token without any permissions. It only reads public repositories.
3. Enter it in the Vercel project as the secret `GITHUB_TOKEN`. Without it, the deployment fails.
4. Keep bots out with Vercel's firewall. All of this is part of the free plan:
   - A rate limit for paths that start with `/api/`, such as 60 requests in 10 minutes for each IP address.
   - A rule that denies paths that start with `/api` when the header `Sec-Fetch-Site` is missing or is not `same-origin`. Then only the page can ask, and not a script or another website.
   - Bot Protection set to "Challenge", and AI Bots set to "Deny".
   - To let agents in, a rule with the action "Bypass" for the paths in [`src/web/agents/paths.ts`](src/web/agents/paths.ts). An agent cannot pass a test for browsers. These paths have their own limits.
5. Add a free Redis database from [Upstash](https://vercel.com/marketplace/upstash) to the project, and deploy again. It remembers the reports, what to list on the start page, and the keys of agents. Without it, every copy of the function remembers its own until Vercel stops it.

| Setting                                | Default                      | Meaning                                                                                                                                        |
| -------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `GITHUB_TOKEN`                         | required                     | Reads repositories, about 300 checks an hour                                                                                                   |
| `AI_GATEWAY_API_KEY`                   | not used on Vercel           | Asks the model that reviews. Without it, Claude Code is asked                                                                                  |
| `REVIEW_MODEL`                         | `anthropic/claude-haiku-5.5` | The model that reviews. On your own computer, it is only used with an `AI_GATEWAY_API_KEY`                                                     |
| `QUESTIONS_PER_DAY`                    | 300                          | How often the model may be asked. A check asks 1 to 3 questions, up to about 15 for a very large plugin. After that, there are no more reviews |
| `AGENT_CHECKS_PER_DAY`                 | 50                           | How many new checks all agents together may start, so that enough is left for people                                                           |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | set by Vercel                | The database from step 5. On your own computer, a folder is used instead                                                                       |
| `PORT`                                 | 3000, not used on Vercel     | Where the website on your own computer listens                                                                                                 |

- One visitor can look up 40 links and make 30 checks in 10 minutes. Vercel starts more copies of the function when there are many visitors, and stops them again. Every copy counts for itself, visitors as well as `QUESTIONS_PER_DAY`. That is why steps 1 and 4 matter.
- The new checks and keys of agents are counted in the database, so all copies share these limits: 20 new checks a day for each key, 20 new keys an hour for each address, 100 new keys an hour in all, and `AGENT_CHECKS_PER_DAY`. If the database does not answer, agents get no new checks. To block an agent, delete `agents:` and its number from the database. The log has that number when a key is used up.
- If the review is missing or a file could not be read, the report is not remembered. Others get it for 1 to 2 minutes, and then the skill is checked again.
- If every link gets "GitHub did not answer", look in the log. A 401 there means that GitHub no longer accepts `GITHUB_TOKEN`, most often because it has expired. Enter a new one, and deploy again.
- If the database does not answer, checks still work, but the same skill is checked again more often. The log then says "Reports are not remembered". Upstash deletes a free database that nobody used for about a month.
- The website does not log requests. Vercel does, with the links that people paste, and keeps them for an hour on its free plan.
- The list from Tranco is downloaded when the website is built. Deploy it again now and then to refresh it.
- To look at a company's website, the server opens addresses that somebody else chose. It only opens public ones, on the usual port, and checks every redirect again.

### Other models

Any model that [Vercel's AI Gateway offers](https://vercel.com/ai-gateway/models) can review: put its name in `REVIEW_MODEL`. It must be able to answer in a given JSON format. The skill's text goes to Vercel and to the company that runs the model.

A model must find harmful skills and must not be talked out of it. Compare models on the test skills before you switch, with an `AI_GATEWAY_API_KEY` in `.env`. This costs money, and Vercel shows how much:

```
npm run try-reviewer -- anthropic/claude-haiku-5.5 deepseek/deepseek-v4.1-flash-1214
```

The plugin always asks Haiku through Claude Code, so that it needs no key.

## Develop

```
npm install
npm run check              # types, lint, formatting and tests: run it before every commit
npm run build              # writes plugin/dist; run it after every change in src/ or data/
npm run website            # builds the website into dist/website and starts it; it needs GITHUB_TOKEN
npm run vercel:build       # builds the website for Vercel into .vercel/output, as Vercel does it
npm run try-reviewer       # lets the real Haiku review the skills in test/data; run it after changing what the model is asked
npm run lint:fix           # fixes what oxlint can fix by itself
npm run format             # formats everything with Prettier
npm run build-website-list # refresh the list of well-known websites
claude --plugin-dir ./plugin  # try it
```

Built with [Effect](https://effect.website) and bundled with esbuild, so users install no packages. Only the `plugin/` folder is installed. `npm test` fails if `plugin/dist` is out of date.

Coding agents look up how Effect is really used in a copy of its source, `repos/effect`. It is not in Git and nothing imports it. `AGENTS.md` says how to download and use it.

`src/core/` is the engine. It does not depend on Claude Code's hooks or settings, so it can serve other tools:

- `checker.ts` checks and approves installed skills; `install-check.ts` checks a source before it is installed.
- `provenance.ts` finds out where a skill comes from, with `accounts.ts` (who owns a repository) and `skill-directory.ts` (skills of the same name).
- `claims.ts` finds the companies that a skill names, with the phrases in `claim-phrases.ts`.
- `proof/` finds out whether a GitHub account belongs to a company. `survey.ts` finds the websites with the company's name, `sources.ts` looks for ties between them and the account, and `rule.ts` decides. To ask one more source, add one function to `SOURCES`.
- `behaviour.ts` finds out what a skill does, from the facts (`facts.ts`), the list of dangerous commands (`dangers.ts`) and an AI model (`reviewer.ts`).
- `verdict/` turns all of that into a colour and a text. `conclude.ts` has the list of everything that keeps a skill from being green. To add a reason, add one function to `CHECKS`.
- `outside-world.ts` puts together everyone who is asked on the internet. All of them, and `AiModel`, `Repositories` and `Approvals`, are Effect services that can be swapped.

`src/claude-code/` connects the engine to Claude Code: `respond.ts` answers its hooks, `installed-skills.ts` finds the skills on this computer, `claude-process.ts` asks Claude, and `prepare.ts` does the slow work in the background when a session starts.

`src/web/` connects it to the website: `api.ts` describes the API, `link.ts` reads what was pasted, `checks.ts` answers, `report-memory.ts` remembers the reports, `ai-gateway.ts` asks the model, and `github/` reads repositories through GitHub's API. `main.ts` starts it on your own computer and `vercel/main.ts` on Vercel. Both use the same `engine.ts` and `routes.ts`.

`src/web/agents/` answers agents: `tools.ts` describes the tools, `handlers.ts` answers them, `answers.ts` puts a report into words that are safe for an agent, `agents.ts` makes and limits keys, and `sign-up.ts` follows the auth.md standard. On Vercel, `vercel/any-copy.ts` lets every running copy answer apps that speak an older version of MCP.

`src/web/page/` is the page itself, built with [React](https://react.dev), [TanStack](https://tanstack.com) Router and Query, [shadcn/ui](https://ui.shadcn.com) and Vite. `page.tsx` sets it up, `place.ts` reads what the address says, `use-answer.ts` asks the API, `words.ts` turns a verdict into words, and `components/` shows them. `sign.tsx` and `halves.tsx` in there draw what a skill says next to what it does: as a whole for green, with a gap for yellow, and slipped apart for red. `components/ui/` holds shadcn's own components, and `style.css` its theme with the colours of the three verdicts.

The tests use recorded answers and pretend skills, described in [`test/data`](test/data/README.md).

## License

[MIT](LICENSE). The plugin contains [Effect](https://effect.website), which has [its own MIT license](plugin/dist/EFFECT-LICENSE).

`data/majestic.txt.gz` holds the first 200,000 websites of the [Majestic Million](https://majestic.com/reports/majestic-million) by Majestic, under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Only their names and order were kept. The plugin contains it too. The second list, [Tranco](https://tranco-list.eu), is downloaded when it is needed.
