type Pieces = Readonly<{
  /** No piece is longer than this. */
  length: number;
  /** How much of every piece is in the next one too, so that a cut hides nothing shorter. */
  overlap: number;
}>;

/** Cuts a long text into pieces that overlap. A character that a cut would split is whole in one. */
export const cutUp = (text: string, { length, overlap }: Pieces): readonly string[] => {
  if (text.length <= length) return [text];
  const step = length - overlap;
  const count = Math.ceil((text.length - overlap) / step);
  return Array.from({ length: count }, (_, index) => {
    const start = index * step;
    return text.slice(start, start + length).toWellFormed();
  });
};
