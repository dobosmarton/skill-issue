import { Schema } from "effect";

/** A source gave no answer. That never counts as "no": it only means that nobody knows. */
export class Unanswered extends Schema.TaggedError<Unanswered>()("Unanswered", {
  source: Schema.String,
  reason: Schema.String,
}) {
  override get message(): string {
    return `${this.source}: ${this.reason}`;
  }
}

/** Turns whatever went wrong while asking a source into "no answer". */
export const unansweredBy =
  (source: string) =>
  ({ message }: Error): Unanswered =>
    new Unanswered({ source, reason: message });
