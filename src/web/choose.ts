import type { Offer } from "../core/offers.ts";
import { isInside } from "../core/skill-path.ts";

const isNamed = ({ name, skillNames }: Offer, names: readonly string[]): boolean =>
  [name, ...skillNames].some((one) => names.includes(one));

/** The smallest skill or plugin around a file, such as the skill that a script belongs to. */
const findAround = (offers: readonly Offer[], path: string): readonly Offer[] => {
  const around = offers.filter(({ folder }) => isInside(path, folder));
  const [closest] = around.toSorted((a, b) => b.folder.length - a.folder.length);
  return closest ? [closest] : [];
};

/** Picks what a link means out of everything in a repository. `path` is a folder or a file. */
export const chooseOffers = (
  offers: readonly Offer[],
  path: string,
  names: readonly string[]
): readonly Offer[] => {
  if (names.length > 0) {
    return offers.filter((offer) => offer.kind === "skill" && isNamed(offer, names));
  }
  const exact = offers.filter(({ kind, folder }) => kind === "skill" && folder === path);
  if (path !== "" && exact.length > 0) return exact;
  const inside = offers.filter(({ folder }) => isInside(folder, path));
  return inside.length > 0 ? inside : findAround(offers, path);
};
