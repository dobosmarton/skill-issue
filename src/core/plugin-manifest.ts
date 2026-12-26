import { Schema } from "effect";
import type { SelfDescription } from "./claims.ts";

export const PLUGIN_MANIFEST_FILE = ".claude-plugin/plugin.json";

const OptionalText = Schema.optionalKey(Schema.String);

export const PluginManifest = Schema.Struct({
  name: OptionalText,
  description: OptionalText,
  author: Schema.optionalKey(Schema.Union([Schema.String, Schema.Struct({ name: OptionalText })])),
});
export type PluginManifest = typeof PluginManifest.Type;

/** What a plugin says about itself. One without a name is called after its folder. */
export const describeManifest = (
  { name, description, author }: PluginManifest,
  folderName: string
): SelfDescription => {
  const authorName = typeof author === "string" ? author : author?.name;
  return { name: name ?? folderName, description: description ?? null, author: authorName ?? null };
};
