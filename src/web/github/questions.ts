import { Schema } from "effect";
import { GraphQL, GraphQLGroup } from "effect/graphql";

/** A part of a question that a variable's name comes after, or that name itself, by turns. */
const cutAtVariables = (text: string): readonly string[] => text.split(/(?<=\$)(\w+)/);

/** What goes in comes from links and repositories, so it is only ever sent as a variable. */
const aboutRepository = (
  selection: string,
  types: Readonly<Record<string, string>> = {}
): GraphQL.DocumentTemplate => ({
  variables: Object.entries({ owner: "String!", name: "String!", ...types }).map(
    ([name, body]) => ({ name, body })
  ),
  selections: [
    { name: "repository", body: cutAtVariables(`(owner:$owner,name:$name){${selection}}`) },
  ],
  fragments: [],
});

const REPOSITORY = { owner: Schema.String, name: Schema.String };
const CURSOR = Schema.optional(Schema.NullOr(Schema.String));
const PageInfo = Schema.Struct({
  hasNextPage: Schema.Boolean,
  endCursor: Schema.NullOr(Schema.String),
});
const Id = Schema.Struct({ oid: Schema.String });
/** How many versions a commit has that a branch or tag does not. None means that it is in there. */
const Comparison = Schema.NullOr(Schema.Struct({ aheadBy: Schema.Finite }));

const inRepository = <const Fields extends Schema.Struct.Fields>(
  fields: Fields
): Schema.Struct<{ repository: Schema.NullOr<Schema.Struct<Fields>> }> =>
  Schema.Struct({ repository: Schema.NullOr(Schema.Struct(fields)) });

const Overview = GraphQL.query("Overview", {
  document: aboutRepository("isPrivate owner{login}name defaultBranchRef{target{oid}}"),
  variables: REPOSITORY,
  result: inRepository({
    isPrivate: Schema.Boolean,
    owner: Schema.Struct({ login: Schema.String }),
    name: Schema.String,
    defaultBranchRef: Schema.NullOr(Schema.Struct({ target: Schema.NullOr(Id) })),
  }),
});

const Kind = GraphQL.query("Kind", {
  document: aboutRepository("object(oid:$id){__typename}", { id: "GitObjectID!" }),
  variables: { ...REPOSITORY, id: Schema.String },
  result: inRepository({ object: Schema.NullOr(Schema.Struct({ __typename: Schema.String })) }),
});

const AheadOfDefault = GraphQL.query("AheadOfDefault", {
  document: aboutRepository("defaultBranchRef{compare(headRef:$commit){aheadBy}}", {
    commit: "String!",
  }),
  variables: { ...REPOSITORY, commit: Schema.String },
  result: inRepository({
    defaultBranchRef: Schema.NullOr(Schema.Struct({ compare: Comparison })),
  }),
});

const AheadOfRefs = GraphQL.query("AheadOfRefs", {
  document: aboutRepository(
    "refs(refPrefix:$prefix,first:100,after:$after){pageInfo{hasNextPage endCursor}nodes{compare(headRef:$commit){aheadBy}}}",
    { prefix: "String!", commit: "String!", after: "String" }
  ),
  variables: { ...REPOSITORY, prefix: Schema.String, commit: Schema.String, after: CURSOR },
  result: inRepository({
    refs: Schema.NullOr(
      Schema.Struct({
        pageInfo: PageInfo,
        nodes: Schema.NullOr(Schema.Array(Schema.NullOr(Schema.Struct({ compare: Comparison })))),
      })
    ),
  }),
});

const Target = { __typename: Schema.String, oid: Schema.String };

const Ref = GraphQL.query("Ref", {
  document: aboutRepository(
    "ref(qualifiedName:$ref){target{__typename oid ...on Tag{target{__typename oid}}}}",
    { ref: "String!" }
  ),
  variables: { ...REPOSITORY, ref: Schema.String },
  result: inRepository({
    ref: Schema.NullOr(
      Schema.Struct({
        target: Schema.NullOr(
          Schema.Struct({
            ...Target,
            /** What a tag with its own message leads to. */
            target: Schema.optionalKey(Schema.Struct(Target)),
          })
        ),
      })
    ),
  }),
});

const FolderEntry = Schema.Struct({
  name: Schema.String,
  type: Schema.String,
  oid: Schema.String,
});
export type FolderEntry = typeof FolderEntry.Type;

const Folder = GraphQL.query("Folder", {
  document: aboutRepository("object(expression:$at){...on Tree{entries{name type oid}}}", {
    at: "String!",
  }),
  variables: { ...REPOSITORY, at: Schema.String },
  result: inRepository({
    object: Schema.NullOr(
      Schema.Struct({
        /** Left out when it is not a folder. */
        entries: Schema.optionalKey(Schema.NullOr(Schema.Array(FolderEntry))),
      })
    ),
  }),
});

const History = GraphQL.query("History", {
  document: aboutRepository(
    "object(oid:$from){...on Commit{history(first:100,after:$after,path:$path){pageInfo{hasNextPage endCursor}nodes{oid}}}}",
    { from: "GitObjectID!", path: "String", after: "String" }
  ),
  variables: {
    ...REPOSITORY,
    from: Schema.String,
    path: Schema.NullOr(Schema.String),
    after: CURSOR,
  },
  result: inRepository({
    object: Schema.NullOr(
      Schema.Struct({
        /** Left out when it is not a commit. */
        history: Schema.optionalKey(
          Schema.Struct({
            pageInfo: PageInfo,
            nodes: Schema.NullOr(Schema.Array(Schema.NullOr(Id))),
          })
        ),
      })
    ),
  }),
});

const FileText = GraphQL.query("FileText", {
  document: aboutRepository("object(oid:$id){...on Blob{text}}", { id: "GitObjectID!" }),
  variables: { ...REPOSITORY, id: Schema.String },
  result: inRepository({
    object: Schema.NullOr(
      Schema.Struct({
        /** Null when it is not text. Long texts are cut off. */
        text: Schema.optionalKey(Schema.NullOr(Schema.String)),
      })
    ),
  }),
});

/** Everything that is asked about a repository. */
export const Questions = GraphQLGroup.make(
  Overview,
  Kind,
  AheadOfDefault,
  AheadOfRefs,
  Ref,
  Folder,
  History,
  FileText
);
