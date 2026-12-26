import { Effect } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const ON_PATH = "claude";

/**
 * The command that starts Claude. Desktop apps and editors often bring their own copy that is not
 * on the PATH, so the one running this hook is used when the system reveals where it is.
 */
export const runningClaude = Effect.fnUntraced(
  function* (
    processId: string | undefined
  ): Effect.fn.Return<string, PlatformError, ChildProcessSpawner.ChildProcessSpawner> {
    if (!processId || !/^\d+$/.test(processId)) return ON_PATH;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const listProcess = ["-o", "comm=", "-p", processId];
    const output = yield* spawner.string(
      ChildProcess.make("ps", listProcess, { stderr: "ignore" })
    );
    const path = output.trim();
    return /^\/.*\/claude$/.test(path) ? path : ON_PATH;
  },
  Effect.orElseSucceed(() => ON_PATH)
);
