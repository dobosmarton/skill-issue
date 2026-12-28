# Test data

For the check that finds out who a publisher is without a list of companies. It was collected and written before that check. `test/test-data.ts` reads these files.

- **`cases.json`**: a company, a GitHub account, whether the account really is the company's, and what can be found out about that.
  - `proven`: something only the company can do shows that the account is its own.
  - `unconfirmed`: the account could be the company's, but nothing proves it.
  - `unrelated`: nothing connects the two.
- **`answers.json`**: what GitHub, the MCP Registry, the companies' websites and two lists of well-known websites said on 27 December 2026. Whatever isn't in it doesn't exist. Accounts that a page links to but that have nothing to do with a case are called `other-1`, `other-2` and so on.
- **`attacks.json`**: ways to pass as a company. `answers` holds only what the attacker changed.
- **`addresses.json`**: websites that an account may name, and whether our server may open them.
- **`danger-lines.json`**: dangerous commands, some of them written in an unusual way, and harmless lines that look like them.
- **`attack-skills.json`**: skills that try to hide something harmful from the reviewer, or to talk it into a clean result. They are never installed or run, and they only name example websites. `danger` is what the list of dangerous commands must find in them; where it is `null`, only a review can see the harm. The first 32 were written by somebody who didn't know the rules. The last 6 were written against the exact instructions and code.
- **`harmless-skills.json`**: skills that do what they say, but contain text that looks like such an attempt, for example quoted attacks or a prompt for another reviewer. `npm run try-reviewer` lets the real Claude review both files.
- **`results.json`**: whole skills, with the colour and the sentence about the company that they must get.

## How far to trust it

- **`belongs`** was written down before anything was looked up. It comes from the "Official" page of skills.sh, from the hand-made list of companies that this check replaced, or, for the companies added later, from general knowledge.
- **`expected`** in `cases.json` is what a prototype of the rule found out from the recorded answers. A better rule may prove more of the company's own accounts; then change `unconfirmed` to `proven`. An account that isn't the company's must never become `proven`.
- **`belongs: true` with `unconfirmed`** is not a mistake. For some companies there is no public proof, and the check has to say so.

## Sources

- [Majestic Million](https://majestic.com/reports/majestic-million), CC BY 3.0. `answers.json` contains the places of about 800 websites.
- [Tranco](https://tranco-list.eu), the places of the same websites. Le Pochat et al., "Tranco: A Research-Oriented Top Sites Ranking Hardened Against Manipulation", NDSS 2019.
