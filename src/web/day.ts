import { DateTime, Effect, Schema } from "effect";

/** For example "2026-12-29". Everyone has the same day, because it is the one in UTC. */
export const Day = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/));
export type Day = typeof Day.Type;

export const today: Effect.Effect<Day> = DateTime.now.pipe(Effect.map(DateTime.formatIsoDateUtc));

/** The days that are over. The last one comes first. */
export const earlierDays = (count: number): Effect.Effect<readonly Day[]> =>
  DateTime.now.pipe(
    Effect.map((now) =>
      Array.from({ length: count }, (_, index) =>
        DateTime.formatIsoDateUtc(DateTime.subtract(now, { days: index + 1 }))
      )
    )
  );
