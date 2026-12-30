import type { TextFile } from "./contents.ts";

const ENCODED = /(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{600,}={0,2}|(?:\\x[0-9a-f]{2}){80,}/gi;
const INVISIBLE = /[\u200B\u2060-\u2064\u202A-\u202E\u2066-\u2069]|[\u{E0000}-\u{E007F}]/u;
/** The flags of England, Scotland and Wales are made of invisible letters behind a black flag. */
const FLAG = /\u{1F3F4}[\u{E0061}-\u{E007A}\u{E0030}-\u{E0039}]+\u{E007F}/gu;
/** Drawing programs cut a picture into lines. */
const PICTURE = /data:(?:image|font)\/[\w.+-]+;base64,[A-Za-z0-9+/=\s]+/g;
/**
 * Lists of words are often packed without spaces. The usual encodings have capitals or digits all
 * over, so never this many small letters in a row. Only the words are left out, not what is next
 * to them, or words would be a place to hide encoded data.
 */
const WORDS = /[a-z]{50,}/g;
const SIGNATURE = /\.sig$/;

const share = (text: string, characters: RegExp): number =>
  (text.match(characters) ?? []).length / text.length;

const MIN_DIGITS = 0.03;
const MIN_CAPITALS = 0.2;
const MIN_SMALL_LETTERS = 0.1;

/** Names and dates also have dashes and underscores, but not this mix of letters and digits. */
const isWebSpelling = (piece: string): boolean =>
  share(piece, /[A-Z]/g) >= MIN_CAPITALS &&
  share(piece, /[a-z]/g) >= MIN_SMALL_LETTERS &&
  share(piece, /\d/g) >= MIN_DIGITS;

/** Encoded data for web addresses has "-" and "_" where the usual spelling has "+" and "/". */
const toUsualSpelling = (text: string): string =>
  text.replace(/[\w-]{32,}/g, (piece) =>
    isWebSpelling(piece) ? piece.replaceAll("-", "+").replaceAll("_", "/") : piece
  );

const PIECE = String.raw`(?:[A-Za-z0-9+/]{32}|(?:\\x[0-9a-f]{2}){8})`;
/**
 * What stands between two pieces of encoded data: a new line, with quotes, a plus or a comment sign.
 * A single dot does not count, because it stands between the parts of a login token.
 */
const SEAM = new RegExp(
  String.raw`(?<=${PIECE}={0,2})(?![.\-_]\w)(?:\\[nr]|\\(?!x)|[^A-Za-z0-9\\]){1,40}(?=${PIECE})`,
  "gi"
);

const HEX = /(?<=^|[^\w+/]|\\[nr])(?:0x)?([0-9a-f]{32,128})(?![\w+/])/gi;
const FINGERPRINT_LENGTHS: ReadonlySet<number> = new Set([32, 40, 64, 96, 128]);
const HEX_OF_LETTERS = /^(?:[2-7][0-9a-f]|0[09ad])+$/i;

/** Text in lines of the same length is not a fingerprint: it only has the codes of letters. */
const isFingerprint = (hex: string): boolean =>
  FINGERPRINT_LENGTHS.has(hex.length) && !HEX_OF_LETTERS.test(hex);

/** A list of fingerprints would otherwise look like encoded data that was cut into lines. */
const withoutFingerprints = (text: string): string =>
  text.replace(HEX, (found, hex: string) => (isFingerprint(hex) ? " " : found));

const MIN_DIFFERENT_CHARACTERS = 10;

/**
 * Two other things look like encoded data that was cut into lines: a list of long names, which
 * hardly has digits, and a drawing made of characters, which only has a few different ones.
 */
const looksEncoded = (joined: string): boolean =>
  share(joined, /\d/g) >= MIN_DIGITS && new Set(joined).size >= MIN_DIFFERENT_CHARACTERS;

const findEncoded = (text: string): readonly string[] => text.match(ENCODED) ?? [];

/** Whether a file holds long encoded data or invisible characters. Nobody can judge those. */
export const hidesText = ({ path, text }: TextFile): boolean => {
  if (SIGNATURE.test(path)) return false;
  const unexplained = toUsualSpelling(
    text.replace(FLAG, "").replace(PICTURE, "").replace(WORDS, " ")
  );
  if (INVISIBLE.test(unexplained) || findEncoded(unexplained).length > 0) return true;
  return findEncoded(withoutFingerprints(unexplained).replace(SEAM, "")).some(looksEncoded);
};
