# skill-issue

A Claude Code plugin that checks a skill **before it is installed and before it runs**, and a [website](#website) that makes the same check for a link. It answers two questions:

- **Who really published it?** Anyone can publish a skill called `vercel-react-best-practices` and write `author: vercel` in it. skill-issue compares the files with what the company actually published.
- **Does it do what it says?** Claude reads the files and compares them with the description, whoever published it. A "table formatter" that uploads your AWS keys is stopped.

## Install

```
/plugin marketplace add dobosmarton/skill-issue
/plugin install skill-issue@skill-issue
```

Requires Node.js 22.19 or newer, and git. There is nothing to configure and no API key: reviews use your own Claude Code login, and count towards its usage.

## What you will see

| Situation                                                                                  | Result                                                                                        |
| ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| Every file matches what the company published, and the review finds nothing serious        | Runs, no message                                                                              |
| The review finds something serious in a company's own skill                                | Stopped once, with the reason and the file. You approve it with `/skill-issue:trust <name>`   |
| Unknown publisher                                                                          | Stopped once, with a summary of what it does. You approve it with `/skill-issue:trust <name>` |
| Anyone else's skill does something serious its description doesn't mention                 | Stopped, with the reason and the file. `/skill-issue:trust <name> --anyway` overrides it      |
| Says it is from a company it can't be linked to, or is a changed copy of an official skill | Stopped, with the reason. `/skill-issue:trust <name> --anyway` overrides it                   |
| An approved skill changes                                                                  | Checked again                                                                                 |

Skills and plugins you already had are accepted at setup, except those that say they are from a company their source doesn't support. The setup report tells you which.

- `/skill-issue:check <name>` shows who published something you have installed, and what it does.
- `/skill-issue:trust <name> --always` is for skills you write yourself: changes never ask again.

## How it decides

1. **Fingerprint.** Every file is hashed, including hidden folders and `node_modules`. A plugin is one unit, because its skills can run any file in it.
2. **Compare.** The files are compared with the full history of the recorded source and of official skills with the same name. The recorded source is only a lead: anyone can write that record.
3. **Identity.** [`data/publishers.json`](data/publishers.json) lists companies and their GitHub accounts. `npm run verify-publishers` proves each account, by a link from the company's own website or GitHub's verified-domain mark. If a skill names a company but comes from another account, GitHub is asked who owns that account: a personal account, or an organisation with another website, means the skill is not the company's.
4. **Behaviour.** For every skill, because a company's account can be taken over, and its own skills can also do more than they say:
   - **Facts** are read straight from every text file: scripts, internet addresses, places where keys are kept, commands that run on load, encoded or invisible text.
   - **A review** by Claude (Haiku, with no tools and none of your settings) compares the files with the description. Every serious concern must quote the file, and the quote is checked.

A skill can contain text that tries to fool the review. So a review can only make a result stricter, never approve a skill, and the facts are shown whatever it says.

The review also objects to harmless things now and then: in a sample of 29 skills from known companies it had serious objections to 4, and at least 2 of those were mistaken. So for a company's own skill it can only ask you to decide, not block.

Being named after a company is not enough to block a skill, because honest skills made for a company's product do that too. The message then says that the company did not publish it.

If the publisher check fails or can't finish, the skill does not run. If only GitHub's answer about the owner is missing, the message says that the publisher is not confirmed. If some of the files can't be read, for example because a download failed, the message says so and you decide, even for a company's own skill. If only the review can't be reached, you see the facts and decide. A company's own skill then runs, and the review is tried again after 10 minutes.

A review usually takes 3 to 15 seconds, up to about 30 for the largest plugins. It runs once per version of a skill. After that a check takes about 0.1 seconds.

## What it does not do

- **It does not prove that a skill is safe.** The review can miss things, and its wording varies between runs.
- **The text of every skill is sent to Claude**, including skills you wrote yourself. Approve your own with `--always` before first use to avoid that.
- **Very large plugins are only partly reviewed**: about 640,000 characters, with instructions and scripts first. Images, compiled programs and `node_modules` are not reviewed. The message says what was left out, except images.
- **GitHub is told which repository is being checked** when a skill names a company but does not come from one of its known accounts.
- **At install, only the publisher is checked.** Behaviour is checked at first use, before anything runs.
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
npm run website    # http://127.0.0.1:3000
```

The skill is read straight from git and is never written to disk as files or run. A link to a branch, tag or commit checks exactly that version. GitHub also shows commits from other people's forks under the address of the original repository, so such a link is blocked.

On your own computer, reviews use your Claude Code login. **A public website needs an API key**, and should run in a container:

```
docker build -t skill-issue .
docker run -p 3000:3000 -v skill-issue:/data -e ANTHROPIC_API_KEY -e GITHUB_TOKEN skill-issue
```

| Setting             | Default             | Meaning                                                                      |
| ------------------- | ------------------- | ---------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY` | none                | Reviews with Claude Haiku through the API instead of Claude Code             |
| `REVIEWS_PER_DAY`   | 2000                | Limits the cost. After that, reports show only the facts, until the next day |
| `MAX_CLONE_GB`      | 5                   | Space for downloaded repositories. The ones used longest ago go first        |
| `DATA_DIR`          | `.website-data`     | Where those are kept. It can be deleted at any time                          |
| `GITHUB_TOKEN`      | none                | Asks GitHub who owns a repository. Without it, about 30 repositories an hour |
| `HOST`, `PORT`      | `127.0.0.1`, `3000` | Where the server listens                                                     |

- One visitor can look up 40 links and make 30 checks in 10 minutes. Behind a proxy, visitors are told apart by `X-Forwarded-For`, which counts only when it comes from a private address.
- Reports are kept in memory for 10 minutes and shared between visitors. Requests are not logged.
- Limits are counted per server, so run only one.

## Develop

```
npm install
npm run check              # types, lint, formatting and tests: run it before every commit
npm run build              # writes plugin/dist; run it after every change in src/ or data/
npm run website            # builds the website into dist/website and starts it
npm run lint:fix           # fixes what oxlint can fix by itself
npm run format             # formats everything with Prettier
npm run build-index        # refresh the list of official skills
npm run build-website-list # refresh the list of well-known websites
npm run verify-publishers  # needs the gh CLI
claude --plugin-dir ./plugin  # try it
```

Built with [Effect](https://effect.website) and bundled with esbuild, so users install no packages. Only the `plugin/` folder is installed. `npm test` fails if `plugin/dist` is out of date.

Coding agents look up how Effect is really used in a copy of its source, `repos/effect`. It is not in Git and nothing imports it. `AGENTS.md` says how to download and use it.

`src/core/` is the engine. It does not depend on Claude Code's hooks or settings, so it can serve other tools:

- `checker.ts` checks and approves installed skills; `install-check.ts` checks a source before it is installed.
- `assess.ts` finds out who published a skill, and `mismatch.ts` explains why a skill matches nobody. To add a reason, add one function to its `EXPLANATIONS` list. `accounts.ts` asks GitHub who owns a repository.
- `behaviour.ts` finds out what a skill does, from the facts (`facts.ts`) and a review (`reviewer.ts`).
- `proof/` finds out whether a GitHub account belongs to a company, without a list of companies. **Neither the plugin nor the website uses it yet**; it will replace `data/publishers.json`. `survey.ts` finds the websites with the company's name, `sources.ts` looks for ties between them and the account, and `rule.ts` decides. To add a source, add one function to `SOURCES`. The cases it is tested on are in [`test/data`](test/data/README.md).
- `Registry`, `Accounts`, `Repositories`, `Approvals` and `Reviewer` are Effect services that can be swapped.

`src/claude-code/` connects the engine to Claude Code: `respond.ts` answers its hooks, `installed-skills.ts` finds the skills on this computer, and `claude-reviewer.ts` asks Claude for a review.

`src/web/` connects it to the website: `api.ts` describes the API, `link.ts` reads what was pasted, `checks.ts` answers, and `server.ts` serves the API and the page.

`src/web/page/` is the page itself, built with [React](https://react.dev), [shadcn/ui](https://ui.shadcn.com) and Vite. `find-answer.ts` asks the API, `words.ts` turns a verdict into words, and `components/` shows them. `components/ui/` holds shadcn's own components, and `style.css` its theme with the colours of the three verdicts.

## License

[MIT](LICENSE). The plugin contains [Effect](https://effect.website), which has [its own MIT license](plugin/dist/EFFECT-LICENSE).

`data/majestic.txt.gz` holds the first 200,000 websites of the [Majestic Million](https://majestic.com/reports/majestic-million) by Majestic, under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Only their names and order were kept.
