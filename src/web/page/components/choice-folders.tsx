import { Link } from "@tanstack/react-router";
import { FolderIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { buttonVariants } from "#components/ui/button";
import { cn } from "#lib/utils";
import type { Choice, FoundRepository, Source } from "../../api.ts";
import type { Folder } from "../folders.ts";
import { linkToSource, placeFor } from "../place.ts";
import { countKinds } from "../words.ts";
import { ChoiceList } from "./choice-list.tsx";

const MOST_IN_PREVIEW = 20;

type SectionProps = Readonly<{ title: string; children: ReactNode }>;

const FolderSection = ({ title, children }: SectionProps): ReactElement => (
  <section className="flex flex-col gap-3">
    <h2 className="flex items-center gap-2 text-lg font-semibold">
      <FolderIcon className="size-5 shrink-0 text-muted-foreground" />
      {title}
    </h2>
    {children}
  </section>
);

type PreviewProps = Readonly<{ source: Source; choices: readonly Choice[]; filter: string }>;

/** A large folder is only shown in full on its own page. */
const FolderPreview = ({ source, choices, filter }: PreviewProps): ReactElement => (
  <>
    <ChoiceList choices={choices.slice(0, MOST_IN_PREVIEW)} filter={filter} />
    {choices.length > MOST_IN_PREVIEW && (
      <Link
        to="."
        search={placeFor(linkToSource(source), filter)}
        className={cn(
          buttonVariants({ variant: "outline" }),
          "h-auto self-start py-2 whitespace-normal"
        )}
      >
        Show all {countKinds(choices)} in {source.folder}
      </Link>
    )}
  </>
);

type Props = Readonly<{ found: FoundRepository; folders: readonly Folder[]; filter: string }>;

export const ChoiceFolders = ({ found, folders, filter }: Props): ReactElement => {
  const { repo, commit, folder: linked } = found;
  return (
    <>
      {folders.map(({ path, choices }) =>
        path === linked ? (
          <FolderSection key={path} title={`Directly in ${linked || repo}`}>
            <ChoiceList choices={choices} filter={filter} />
          </FolderSection>
        ) : (
          <FolderSection key={path} title={path}>
            <FolderPreview
              source={{ repo, commit, folder: path }}
              choices={choices}
              filter={filter}
            />
          </FolderSection>
        )
      )}
    </>
  );
};
