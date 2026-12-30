import { Schema } from "effect";
import type { VercelFunction } from "../src/web/vercel/function.ts";

export const WEBSITE = "https://skill-issue.example";
export const VISITOR = { host: "skill-issue.example", "x-forwarded-for": "203.0.113.7" };

export const Registration = Schema.Struct({
  registration_id: Schema.String,
  registration_type: Schema.String,
  identity_assertion: Schema.String,
  assertion_expires: Schema.String,
  pre_claim_scopes: Schema.Array(Schema.String),
});

export const readJson = async <S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  response: Response
): Promise<S["Type"]> => Schema.decodeUnknownSync(schema)(await response.json());

/** Sends a form or JSON. */
export const post = (
  { fetch }: VercelFunction,
  path: string,
  body: object | string
): Promise<Response> => {
  const isForm = body instanceof URLSearchParams;
  const type = isForm ? "application/x-www-form-urlencoded" : "application/json";
  return fetch(
    new Request(`${WEBSITE}${path}`, {
      method: "POST",
      headers: { ...VISITOR, "content-type": type },
      body: isForm || typeof body === "string" ? body : JSON.stringify(body),
    })
  );
};

export const register = (website: VercelFunction): Promise<Response> =>
  post(website, "/agent/identity", { type: "anonymous" });

export const getKey = async (website: VercelFunction): Promise<string> =>
  (await readJson(Registration, await register(website))).identity_assertion;
