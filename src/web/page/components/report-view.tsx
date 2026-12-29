import { Link, useMatch } from "@tanstack/react-router";
import { ChevronLeftIcon } from "lucide-react";
import type { ReactElement } from "react";
import { buttonVariants } from "#components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableRow } from "#components/ui/table";
import { cn } from "#lib/utils";
import type { Report } from "../../api.ts";
import { sortDetails } from "../findings.ts";
import type { Finding } from "../findings.ts";
import { linkToRepository, linkToSource } from "../place.ts";
import { formatDay } from "../words.ts";
import { Halves } from "./halves.tsx";
import { BulletList, Section, SectionTitle } from "./section.tsx";
import { VerdictPanel } from "./verdict.tsx";

/** Back to the list it was chosen from, or else to everything in its repository. */
const ChooseAnother = ({ report }: Readonly<{ report: Report }>): ReactElement | null => {
  const { cameFrom } = useMatch({ from: "/$" }).context;
  if (!cameFrom && !report.hasOthers) return null;
  return (
    <Link
      to="."
      search={cameFrom?.place ?? { link: linkToRepository(report) }}
      state={{ askedAt: cameFrom?.askedAt }}
      className={cn(buttonVariants({ variant: "link" }), "self-start px-0")}
    >
      <ChevronLeftIcon />
      Choose another skill
    </Link>
  );
};

const Subject = ({ report }: Readonly<{ report: Report }>): ReactElement => (
  <p>
    The {report.kind} <strong>{report.name}</strong> in{" "}
    <a href={linkToSource(report)} rel="noreferrer">
      {report.repo}
    </a>
    , <span className="whitespace-nowrap">version {report.commit.slice(0, 8)}</span>. Checked on{" "}
    <span className="whitespace-nowrap">{formatDay(report.checkedOn)}</span>.
  </p>
);

const describeMissing = ({ isFullyRead }: Report["assessment"]): string =>
  isFullyRead === false ? "No description could be read." : "It has no description.";

type ComparisonProps = Readonly<{ report: Report; summary: readonly string[] }>;

/** Side by side, because the difference between the two is what matters. */
const Comparison = ({ report, summary }: ComparisonProps): ReactElement => (
  <Halves
    verdict={report.assessment.verdict}
    fill="bg-card"
    says={
      <>
        <SectionTitle>What it says it does</SectionTitle>
        <p>{report.description ?? describeMissing(report.assessment)}</p>
      </>
    }
    does={
      <>
        <SectionTitle>What its files really do</SectionTitle>
        <p>{summary.length > 0 ? summary.join(" ") : "This could not be reviewed."}</p>
      </>
    }
  />
);

const FindingRow = ({ name, facts }: Finding): ReactElement => (
  <TableRow className="max-sm:flex max-sm:flex-col max-sm:py-2">
    <TableHead
      scope="row"
      className="h-auto py-1 pl-0 align-top whitespace-normal sm:w-1/3 sm:py-2"
    >
      {name}
    </TableHead>
    <TableCell className="py-1 pr-0 align-top whitespace-normal max-sm:pl-0 sm:py-2">
      {facts.map((fact) => (
        <p key={fact}>{fact}</p>
      ))}
    </TableCell>
  </TableRow>
);

export const Details = ({
  findings,
}: Readonly<{ findings: readonly Finding[] }>): ReactElement | null =>
  findings.length === 0 ? null : (
    <Section title="Details">
      <Table>
        <TableBody>
          {findings.map((finding) => (
            <FindingRow key={finding.name} {...finding} />
          ))}
        </TableBody>
      </Table>
    </Section>
  );

export const ReportView = ({ report }: Readonly<{ report: Report }>): ReactElement => {
  const { reasons, summary, notes, others } = sortDetails(report.assessment.details);
  return (
    <>
      <ChooseAnother report={report} />
      <VerdictPanel assessment={report.assessment} reasons={reasons}>
        <Subject report={report} />
      </VerdictPanel>
      <Comparison report={report} summary={summary} />
      {notes.length > 0 && (
        <Section title="Worth knowing">
          <BulletList items={notes} />
        </Section>
      )}
      <Details findings={others} />
    </>
  );
};
