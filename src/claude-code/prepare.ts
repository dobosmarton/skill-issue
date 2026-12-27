/** Runs in the background when a session starts, so that the first check does not have to wait. */
const { prepareSources } = await import("./main.ts");
await prepareSources();
