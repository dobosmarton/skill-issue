# skill-issue

A Claude Code plugin that checks a skill **before it is installed and before it runs**. It answers two questions:

- **Who really published it?** Anyone can publish a skill called `vercel-react-best-practices` and write `author: vercel` in it. skill-issue compares the files with what the company actually published.
- **Does it do what it says?** If no known company published it, Claude reads the files and compares them with the description. A "table formatter" that uploads your AWS keys is stopped.

## Install

```
/plugin marketplace add <owner>/skill-issue
/plugin install skill-issue@skill-issue
```

Requires Node.js 22.19 or newer, and git. There is nothing to configure and no API key: reviews use your own Claude Code login, and count towards its usage.

## What you will see

| Situation                                                                        | Result                                                                                        |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Every file matches what the company published                                    | Runs, no message                                                                              |
| Unknown publisher                                                                | Stopped once, with a summary of what it does. You approve it with `/skill-issue:trust <name>` |
| Does something serious its description doesn't mention                           | Stopped, with the reason and the file. `/skill-issue:trust <name> --anyway` overrides it      |
| Names a company it can't be linked to, or is a changed copy of an official skill | Stopped, with the reason. `/skill-issue:trust <name> --anyway` overrides it                   |
| An approved skill changes                                                        | Checked again                                                                                 |

Skills and plugins you already had are accepted at setup, except those that name a company their source doesn't support. The setup report tells you which.

- `/skill-issue:check <name>` shows who published something you have installed, and what it does.
- `/skill-issue:trust <name> --always` is for skills you write yourself: changes never ask again.

## How it decides

1. **Fingerprint.** Every file is hashed, including hidden folders and `node_modules`. A plugin is one unit, because its skills can run any file in it.
2. **Compare.** The files are compared with the full history of the recorded source and of official skills with the same name. The recorded source is only a lead: anyone can write that record.
3. **Identity.** [`data/publishers.json`](data/publishers.json) lists companies and their GitHub accounts. `npm run verify-publishers` proves each account, by a link from the company's own website or GitHub's verified-domain mark.
4. **Behaviour.** Only for skills that no known company published:
   - **Facts** are read straight from every text file: scripts, internet addresses, places where keys are kept, commands that run on load, encoded or invisible text.
   - **A review** by Claude (Haiku, with no tools and none of your settings) compares the files with the description. Every serious concern must quote the file, and the quote is checked.

A skill can contain text that tries to fool the review. So a review can only make a result stricter, never approve a skill, and the facts are shown whatever it says.

If the publisher check fails or can't finish, the skill does not run. If only the review can't be reached, you see the facts and decide.

A review usually takes 3 to 15 seconds, up to about 30 for the largest plugins. It runs once per version of a skill. After that a check takes about 0.1 seconds.

## What it does not do

- **It does not prove that a skill is safe.** The review can miss things, and its wording varies between runs.
- **The text of unknown skills is sent to Claude**, including skills you wrote yourself. Approve your own with `--always` before first use to avoid that.
- **Very large plugins are only partly reviewed**: about 640,000 characters, with instructions and scripts first. Images, compiled programs and `node_modules` are not reviewed. The message says what was left out, except images.
- **At install, only the publisher is checked.** Behaviour is checked at first use, before anything runs.
- **Plugins can run code without a skill being used**, through their own hooks and servers. Those are not stopped.
- **An agent can open a skill's files directly** instead of loading the skill.
- **Skill descriptions reach the agent at startup**, before any check.
- **The approval list is guarded against direct edits by the agent**, not against a program already running on your computer.
- Python skills can write `__pycache__` files into their own folder. That counts as a change, so you are asked again.
- Only GitHub sources can be verified. Windows is untested.

## Develop

```
npm install
npm run check              # types, lint, formatting and tests: run it before every commit
npm run build              # writes plugin/dist; run it after every change in src/ or data/
npm run lint:fix           # fixes what oxlint can fix by itself
npm run format             # formats everything with Prettier
npm run build-index        # refresh the list of official skills
npm run verify-publishers  # needs the gh CLI
claude --plugin-dir ./plugin  # try it
```

Built with [Effect](https://effect.website) and bundled with esbuild, so users install no packages. Only the `plugin/` folder is installed. `npm test` fails if `plugin/dist` is out of date.

`repos/effect` is a read-only copy of Effect's source, so that coding agents can look up how it is really used. Nothing imports it. `AGENTS.md` says how to use and update it.

`src/core/` is the engine. It does not depend on Claude Code's hooks or settings, so it can serve other tools:

- `checker.ts` checks and approves installed skills; `install-check.ts` checks a source before it is installed.
- `assess.ts` finds out who published a skill, and `mismatch.ts` explains why a skill matches nobody. To add a reason, add one function to its `EXPLANATIONS` list.
- `behaviour.ts` finds out what a skill does, from the facts (`facts.ts`) and a review (`reviewer.ts`).
- `Registry`, `Repositories`, `Approvals` and `Reviewer` are Effect services that can be swapped.

`src/claude-code/` connects the engine to Claude Code: `respond.ts` answers its hooks, `installed-skills.ts` finds the skills on this computer, and `claude-reviewer.ts` asks Claude for a review.
