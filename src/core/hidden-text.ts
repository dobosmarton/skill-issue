import type { TextFile } from "./contents.ts";

const ENCODED = /[A-Za-z0-9+/]{600,}={0,2}|(?:\\x[0-9a-f]{2}){80,}/i;
const INVISIBLE = /[\u200B\u2060-\u2064\u202A-\u202E\u2066-\u2069]|[\u{E0000}-\u{E007F}]/u;
/** The flags of England, Scotland and Wales are made of invisible letters behind a black flag. */
const FLAG = /\u{1F3F4}[\u{E0061}-\u{E007A}\u{E0030}-\u{E0039}]+\u{E007F}/gu;
const PICTURE = /data:(?:image|font)\/[\w.+-]+;base64,[A-Za-z0-9+/=]+/g;
const SIGNATURE = /\.sig$/;

/** Whether a file holds long encoded data or invisible characters. Nobody can judge those. */
export const hidesText = ({ path, text }: TextFile): boolean => {
  if (SIGNATURE.test(path)) return false;
  const visible = text.replace(FLAG, "").replace(PICTURE, "");
  return ENCODED.test(visible) || INVISIBLE.test(visible);
};
