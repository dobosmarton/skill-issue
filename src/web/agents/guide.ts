import { Duration } from "effect";
import { CHECKS_PER_AGENT, KEY_LASTS, KEYS_PER_ADDRESS } from "./agents.ts";
import { AGENT_PATHS } from "./paths.ts";

export const JWT_BEARER = "urn:ietf:params:oauth:grant-type:jwt-bearer";

const DAYS = Duration.toDays(KEY_LASTS);

const KEEPING = `## Keep the key

Use the same key until it expires. Everyone at your IP address shares ${KEYS_PER_ADDRESS} new keys an hour. Keep the
key out of files that you share.

## Errors

Answers with an error look like \`{ "error": "…", "error_description": "…" }\`.

- \`invalid_request\`: the request does not look like the one above.
- \`service_auth_not_enabled\`, \`issuer_not_enabled\`: only \`anonymous\` works here.
- \`unsupported_grant_type\`: only the grant type above works here.
- \`invalid_grant\`: the key is unknown or has expired. Get a new one.
- \`rate_limited\`: wait an hour, then try again.
- \`temporarily_unavailable\`: wait a few minutes, then try again.
`;

/** Tells an agent how to get a key by itself. The format is described at https://workos.com/auth-md. */
export const writeGuide = (origin: string): string => `# auth.md

This is for AI agents. skill-issue checks who really published a skill or plugin on GitHub, and
whether it does what it says. It is free, and there is no account.

- MCP server: ${origin}${AGENT_PATHS.mcp} (Streamable HTTP)
- Without a key you can find skills and read results from earlier days.
- With a key you can also start new checks, up to ${CHECKS_PER_AGENT} a day.

## Get a key

If you are connected to the MCP server, its tool \`get_key\` makes one. Without MCP, or to follow the
standard for this, use the address below. You can do this yourself. No human has to sign up or
confirm anything.

\`\`\`http
POST ${origin}${AGENT_PATHS.register}
Content-Type: application/json

{ "type": "anonymous" }
\`\`\`

\`\`\`json
{
  "registration_id": "…",
  "registration_type": "anonymous",
  "identity_assertion": "skill_issue_…",
  "assertion_expires": "…",
  "pre_claim_scopes": ["check"]
}
\`\`\`

\`identity_assertion\` is your key. It works for ${DAYS} days.

## Use the key

Send it to the MCP server with every request:

\`\`\`http
Authorization: Bearer skill_issue_…
\`\`\`

If you cannot change the headers of a server that is already connected, give the key to the tool
\`check_skill\` as \`key\`.

Clients that follow OAuth can exchange the key for an access token first:

\`\`\`http
POST ${origin}${AGENT_PATHS.token}
Content-Type: application/x-www-form-urlencoded

grant_type=${JWT_BEARER}&assertion=skill_issue_…
\`\`\`

${KEEPING}`;
