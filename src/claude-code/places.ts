import { homedir } from "node:os";
import { join } from "node:path";

/** Where Claude Code keeps things on this computer. */
export type Places = Readonly<{ home: string; configDir: string; managedDir: string }>;

const MANAGED_DIRS: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "/Library/Application Support/ClaudeCode",
  win32: "C:\\Program Files\\ClaudeCode",
};

export const defaultPlaces = (): Places => ({
  home: homedir(),
  configDir: process.env["CLAUDE_CONFIG_DIR"] ?? join(homedir(), ".claude"),
  managedDir: MANAGED_DIRS[process.platform] ?? "/etc/claude-code",
});
