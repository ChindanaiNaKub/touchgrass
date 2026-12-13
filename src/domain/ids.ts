declare const brand: unique symbol;

export type Brand<T, B extends string> = T & { readonly [brand]: B };

export type MachineId = Brand<string, "MachineId">;
export type ActorId = Brand<string, "ActorId">;

/** Trusted constructor. Only parse.ts, session.ts and tests brand strings. */
export function machineId(raw: string): MachineId {
  return brandCheck(raw) as MachineId;
}

export function actorId(raw: string): ActorId {
  return brandCheck(raw) as ActorId;
}

export function newActorId(): ActorId {
  return actorId(crypto.randomUUID());
}

function brandCheck(raw: string): string {
  if (typeof raw !== "string" || raw.trim().length === 0) throw new Error("An id must be a non-empty string.");
  return raw;
}
