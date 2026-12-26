const SHELL_TOOLS: readonly string[] = ["Bash", "PowerShell"];

export const isShellTool = (tool: string): boolean => SHELL_TOOLS.includes(tool);
