import { Context, Effect, Layer } from "effect";
import type { Scope } from "effect";
import { Persistence } from "effect/persistence";

export type Storage = Layer.Layer<Persistence.Persistence>;
type Store = Persistence.BackingPersistence["Service"];

const storageWith = (make: Store["make"]): Storage =>
  Persistence.layer.pipe(Layer.provide(Layer.succeed(Persistence.BackingPersistence, { make })));

export const storageThat = (answers: Effect.Effect<never, Persistence.PersistenceError>): Storage =>
  storageWith(() =>
    Effect.succeed({
      get: () => answers,
      getMany: () => answers,
      set: () => answers,
      setMany: () => answers,
      remove: () => answers,
      clear: answers,
    })
  );

/** Notes everything that it should store, and never has anything. */
export const storageThatNotes = (stored: string[]): Storage =>
  storageWith(() =>
    Effect.succeed({
      get: () => Effect.undefined,
      getMany: () => Effect.die("not used"),
      set: (...entry) => Effect.sync(() => void stored.push(JSON.stringify(entry))),
      setMany: (entries) => Effect.sync(() => void stored.push(JSON.stringify(entries))),
      remove: () => Effect.void,
      clear: Effect.void,
    })
  );

/** Outlives the website, and others can write to it while its answer is on the way. */
export const lastingStorage: Effect.Effect<Storage, never, Scope.Scope> = Layer.build(
  Persistence.layerBackingMemory
).pipe(
  Effect.map(Context.get(Persistence.BackingPersistence)),
  Effect.map((database) =>
    storageWith((storeId) =>
      database.make(storeId).pipe(
        Effect.map((store) => ({
          ...store,
          getMany: (keys) => store.getMany(keys).pipe(Effect.tap(Effect.yieldNow)),
        }))
      )
    )
  )
);
