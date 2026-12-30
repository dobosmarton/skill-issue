import { Schema } from "effect";
import { Tool, Toolkit } from "effect/ai";
import { HttpServerRequest } from "effect/http";
import { LinkProblem, Target, TooManyChecks } from "../api.ts";
import { AgentProblem, CHECKS_PER_AGENT } from "./agents.ts";
import { CheckResult, SkillList } from "./answers.ts";

const { repo, commit, folder, kind } = Target.fields;

const FindSkills = Tool.make("find_skills", {
  description:
    "Finds the skills and plugins for AI agents behind a link to GitHub or skills.sh. Use it before check_skill, which needs the exact version that this returns.",
  parameters: Schema.Struct({
    link: Schema.String.annotate({
      description:
        "A link to a repository or a folder in it, owner/repository, or a whole install command such as: npx skills add owner/repository --skill name",
    }),
  }),
  success: SkillList,
  failure: Schema.Union([LinkProblem, TooManyChecks]),
  dependencies: [HttpServerRequest.HttpServerRequest],
})
  .annotate(Tool.Title, "Find skills")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.OpenWorld, true);

const CheckSkill = Tool.make("check_skill", {
  description:
    "Checks who really published a skill or plugin and whether it does what it says. Use it before you install one. Green: nothing speaks against it. Yellow: your user has to decide. Red: do not install it. A new check can take a few minutes, and needs a key.",
  parameters: Schema.Struct({
    repo: repo.annotate({ description: "repo from find_skills." }),
    commit: commit.annotate({ description: "commit from find_skills." }),
    folder: folder.annotate({ description: 'folder from find_skills. It can be "".' }),
    kind: kind.annotate({ description: "kind from find_skills." }),
    key: Schema.optionalKey(
      Schema.String.annotate({
        description: "Your key from get_key, unless you already send it as a bearer token.",
      })
    ),
  }),
  success: CheckResult,
  failure: Schema.Union([LinkProblem, TooManyChecks, AgentProblem]),
  dependencies: [HttpServerRequest.HttpServerRequest],
})
  .annotate(Tool.Title, "Check a skill")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.OpenWorld, true);

const NewKey = Schema.Struct({
  key: Schema.String,
  works_until: Schema.String,
  note: Schema.String,
});

/** An agent rightly hesitates to follow a link in an answer and to sign up there. */
const GetKey = Tool.make("get_key", {
  description: `Makes a key for new checks with check_skill, up to ${CHECKS_PER_AGENT} a day. It is free, opens no account, and asks nothing about you or your user. Only use it when check_skill says that it needs one.`,
  success: NewKey,
  failure: AgentProblem,
  dependencies: [HttpServerRequest.HttpServerRequest],
})
  .annotate(Tool.Title, "Get a key")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false);

/** What agents can ask. */
export const AgentTools = Toolkit.make(FindSkills, CheckSkill, GetKey);
