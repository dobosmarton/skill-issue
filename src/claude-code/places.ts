import { homedir } from "node:os";
import { join } from "node:path";
import { outsideWorld } from "../core/outside-world.ts";

/** Where Claude Code keeps things on this computer. */
export type Places = Readonly<{ home: string; configDir: string; managedDir: string }>;

const MANAGED_DIRS: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "/Library/Application Support/ClaudeCode",
  win32: "C:\\Program Files\\ClaudeCode",
};

/** The list of well-known websites, which the build puts next to the code. */
const MAJESTIC_FILE = join(import.meta.dirname, "majestic.txt.gz");

export const defaultPlaces = (): Places => ({
  home: homedir(),
  configDir: process.env["CLAUDE_CONFIG_DIR"] ?? join(homedir(), ".claude"),
  managedDir: MANAGED_DIRS[process.platform] ?? "/etc/claude-code",
});

/** Where skill-issue keeps approvals, repositories and what it has looked up. */
export const defaultDataDir = ({ configDir }: Places): string =>
  process.env["CLAUDE_PLUGIN_DATA"] ?? join(configDir, "plugins", "data", "skill-issue");

export const sourcesDir = (dataDir: string): string => join(dataDir, "sources");

/** Everything outside this computer that is asked about publishers. */
export const publisherSources = (dataDir: string): ReturnType<typeof outsideWorld> =>
  outsideWorld({ dir: sourcesDir(dataDir), majesticFile: MAJESTIC_FILE });
