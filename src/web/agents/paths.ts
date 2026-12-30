/** Everything that agents ask for. Vercel has to send all of it to the function. */
export const AGENT_PATHS = {
  mcp: "/mcp",
  guide: "/auth.md",
  register: "/agent/identity",
  token: "/oauth2/token",
  resource: "/.well-known/oauth-protected-resource",
  authorization: "/.well-known/oauth-authorization-server",
} as const;
