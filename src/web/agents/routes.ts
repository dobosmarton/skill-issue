import { Layer } from "effect";
import { McpProtocol, McpServer } from "effect/ai";
import manifest from "../../../package.json" with { type: "json" };
import { agentTools } from "./handlers.ts";
import { AGENT_PATHS } from "./paths.ts";
import { signUpRoutes } from "./sign-up.ts";

const INSTRUCTIONS =
  "Checks who really published a skill or plugin for AI agents, and whether it does what it says. Before you install one, call find_skills with its link and then check_skill with what you want to install. Only install the exact version that was checked.";

const mcpServer = McpServer.layerHttp({
  name: manifest.name,
  version: manifest.version,
  description: manifest.description,
  instructions: INSTRUCTIONS,
  path: AGENT_PATHS.mcp,
  // The newest one needs no session, so any running copy of the website can answer. The older ones
  // are for apps that do not know it yet.
  protocols: [McpProtocol.v2026_07_28, McpProtocol.v2025_11_25, McpProtocol.v2025_06_18],
  // Nothing here changes while the website runs, so nobody has to wait for news.
  allowSubscriptions: false,
  registrations: agentTools,
});

/** Everything that is there for agents instead of people. */
export const agentRoutes = Layer.mergeAll(mcpServer, signUpRoutes);
