import type { Choice } from "../api.ts";

/** What can be chosen in one folder. */
export type Folder = Readonly<{ path: string; choices: readonly Choice[] }>;

/** The folder right below the linked one that something lies in, or else the linked one itself. */
const folderOf = ({ folder }: Choice, linked: string): string => {
  const start = linked === "" ? "" : `${linked}/`;
  const [first = "", ...deeper] = folder.slice(start.length).split("/");
  return deeper.length === 0 ? linked : start + first;
};

/** The linked folder itself comes first, then small ones, so that a large one does not hide them. */
export const groupByFolder = (choices: readonly Choice[], linked: string): readonly Folder[] => {
  const folders = [...Map.groupBy(choices, (choice) => folderOf(choice, linked))]
    .map(([path, inside]) => ({ path, choices: inside }))
    .toSorted((a, b) => a.choices.length - b.choices.length);
  return [
    ...folders.filter(({ path }) => path === linked),
    ...folders.filter(({ path }) => path !== linked),
  ];
};

const matches = ({ name, description }: Choice, filter: string): boolean =>
  `${name} ${description ?? ""}`.toLowerCase().includes(filter.trim().toLowerCase());

/** Leaves out what does not match, and folders in which nothing does. */
export const filterFolders = (folders: readonly Folder[], filter: string): readonly Folder[] =>
  folders
    .map(({ path, choices }) => ({
      path,
      choices: choices.filter((choice) => matches(choice, filter)),
    }))
    .filter(({ choices }) => choices.length > 0);
