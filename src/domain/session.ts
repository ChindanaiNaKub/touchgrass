import type { AnyStateMachine } from "xstate";
import type { TestModelResult } from "../test-model/types.ts";
import { initialState, stepFrom } from "./actors.ts";
import { newActorId, newTestRunId, type ActorId, type MachineId, type TestRunId } from "./ids.ts";
import { compileMachine, type MachineConfig } from "./machine.ts";
import type { ActorEvent, SnapshotView } from "./snapshot.ts";

export type Ok<T> = { readonly ok: true; readonly value: T };
export type Err<E> = { readonly ok: false; readonly error: E };
export type Result<T, E> = Ok<T> | Err<E>;

export type RegisteredMachine = {
  readonly id: MachineId;
  /** Compiled at registration. Never returned from a wire-shaped function. */
  readonly machine: AnyStateMachine;
};

export type MachineSummary = {
  readonly id: MachineId;
  /** machine.config: the portable form, with no refs and no compiled code. */
  readonly config: MachineConfig;
};

export type LiveActor = {
  readonly id: ActorId;
  readonly machineId: MachineId;
  /** Carries status. There is no second status field to drift from it. */
  readonly snapshot: SnapshotView;
};

export type InspectEvent =
  | {
      readonly kind: "actor";
      readonly seq: number;
      readonly at: number;
      readonly actorId: ActorId;
      readonly machineId: MachineId;
      readonly snapshot: SnapshotView;
    }
  | {
      readonly kind: "event";
      readonly seq: number;
      readonly at: number;
      readonly actorId: ActorId;
      readonly event: ActorEvent;
      /** Set when one actor sends to another. PR-1 always writes null. */
      readonly source: ActorId | null;
    }
  | {
      readonly kind: "snapshot";
      readonly seq: number;
      readonly at: number;
      readonly actorId: ActorId;
      readonly snapshot: SnapshotView;
    }
  | {
      readonly kind: "test_run";
      readonly seq: number;
      readonly at: number;
      readonly id: TestRunId;
      readonly machineId: MachineId;
      readonly tool: TestRunTool;
      readonly result: TestModelResult;
    };

export type Session = {
  readonly machines: ReadonlyMap<MachineId, RegisteredMachine>;
  readonly actors: ReadonlyMap<ActorId, LiveActor>;
  readonly events: readonly InspectEvent[];
};

export type Clock = { readonly now: () => number };

export const systemClock: Clock = { now: () => Date.now() };

export const INSPECT_LIMIT = 500;

export function emptySession(): Session {
  return { machines: new Map(), actors: new Map(), events: [] };
}

export function nextSeq(session: Session): number {
  return (session.events.at(-1)?.seq ?? 0) + 1;
}

export type SessionError =
  | { readonly code: "bad_input"; readonly path: string; readonly message: string }
  | { readonly code: "machine_invalid"; readonly message: string }
  | { readonly code: "machine_exists"; readonly machineId: MachineId }
  | { readonly code: "machine_missing"; readonly machineId: MachineId }
  | { readonly code: "actor_conflict"; readonly actorId: ActorId; readonly machineId: MachineId }
  | { readonly code: "actor_missing"; readonly actorId: ActorId }
  | { readonly code: "actor_inactive"; readonly actorId: ActorId; readonly status: "done" | "error" }
  | {
      readonly code: "event_not_handled";
      readonly actorId: ActorId;
      readonly event: string;
      readonly state: string[];
    };

export type ErrorCode = SessionError["code"];
export type ErrorOf<C extends ErrorCode> = Extract<SessionError, { code: C }>;

export type ParseError = ErrorOf<"bad_input">;
export type RegisterMachineError = ErrorOf<"machine_invalid" | "machine_exists">;
export type CreateActorError = ErrorOf<"machine_missing" | "actor_conflict">;
export type SendError = ErrorOf<"actor_missing" | "machine_missing" | "actor_inactive" | "event_not_handled">;
export type RecordTestRunError = ErrorOf<"machine_missing">;

export type TestRunTool = "test_paths" | "property_test";

export type RecordTestRunInput = {
  /** Omit and the domain generates one. Supply it to make retries idempotent. */
  readonly id?: TestRunId;
  readonly machineId: MachineId;
  readonly tool: TestRunTool;
  readonly result: TestModelResult;
};

export type RegisterMachineInput = { readonly id: MachineId; readonly config: MachineConfig };

export type CreateActorInput = {
  /** Omit and the domain generates one. Supply it to make retries idempotent. */
  readonly id?: ActorId;
  readonly machineId: MachineId;
  /** XState actor input. JSON-safe for wire callers. */
  readonly input?: unknown;
};

export type InspectQuery = {
  /** Exclusive. Pass the last seq you saw. */
  readonly since?: number;
  readonly limit?: number;
  readonly actorId?: ActorId;
};

export function registerMachine(
  session: Session,
  input: RegisterMachineInput,
): Result<{ session: Session; machine: MachineSummary }, RegisterMachineError> {
  if (session.machines.has(input.id)) return err({ code: "machine_exists", machineId: input.id });
  const compiled = compileMachine(input.config);
  if (!compiled.ok) return err({ code: "machine_invalid", message: compiled.message });
  const machine: MachineSummary = { id: input.id, config: compiled.machine.config };
  const machines = new Map(session.machines);
  machines.set(input.id, { id: input.id, machine: compiled.machine });
  return ok({ session: { ...session, machines }, machine });
}

export function createActor(
  session: Session,
  input: CreateActorInput,
  clock: Clock = systemClock,
): Result<{ session: Session; actor: LiveActor }, CreateActorError> {
  const registered = session.machines.get(input.machineId);
  if (!registered) return err({ code: "machine_missing", machineId: input.machineId });
  const id = input.id ?? newActorId();
  const existing = session.actors.get(id);
  if (existing) {
    if (existing.machineId === input.machineId) return ok({ session, actor: existing });
    return err({ code: "actor_conflict", actorId: id, machineId: input.machineId });
  }
  const actor: LiveActor = {
    id,
    machineId: input.machineId,
    snapshot: initialState(registered.machine, input.input),
  };
  const actors = new Map(session.actors);
  actors.set(id, actor);
  const event: InspectEvent = {
    kind: "actor",
    seq: nextSeq(session),
    at: clock.now(),
    actorId: id,
    machineId: input.machineId,
    snapshot: actor.snapshot,
  };
  return ok({ session: { ...session, actors, events: appended(session.events, [event]) }, actor });
}

export function send(
  session: Session,
  actorId: ActorId,
  event: ActorEvent,
  clock: Clock = systemClock,
): Result<{ session: Session; snapshot: SnapshotView }, SendError> {
  const actor = session.actors.get(actorId);
  if (!actor) return err({ code: "actor_missing", actorId });
  const registered = session.machines.get(actor.machineId);
  if (!registered) return err({ code: "machine_missing", machineId: actor.machineId });
  if (actor.snapshot.status !== "active") {
    return err({ code: "actor_inactive", actorId, status: actor.snapshot.status });
  }
  const step = stepFrom(registered.machine, actor.snapshot, event);
  if (step.kind === "unchanged") {
    return err({ code: "event_not_handled", actorId, event: event.type, state: actor.snapshot.active });
  }
  const snapshot: SnapshotView =
    step.kind === "moved"
      ? step.after
      : { ...actor.snapshot, status: "error", error: step.error };
  const at = clock.now();
  const seq = nextSeq(session);
  const actors = new Map(session.actors);
  actors.set(actorId, { ...actor, snapshot });
  const events: InspectEvent[] = [
    { kind: "event", seq, at, actorId, event, source: null },
    { kind: "snapshot", seq: seq + 1, at, actorId, snapshot },
  ];
  return ok({ session: { ...session, actors, events: appended(session.events, events) }, snapshot });
}

export function recordTestRun(
  session: Session,
  input: RecordTestRunInput,
  clock: Clock = systemClock,
): Result<{ session: Session; event: Extract<InspectEvent, { kind: "test_run" }> }, RecordTestRunError> {
  if (!session.machines.has(input.machineId)) {
    return err({ code: "machine_missing", machineId: input.machineId });
  }
  const id = input.id ?? newTestRunId();
  const existing = session.events.find(
    (event): event is Extract<InspectEvent, { kind: "test_run" }> =>
      event.kind === "test_run" && event.id === id,
  );
  if (existing) return ok({ session, event: existing });
  const event: Extract<InspectEvent, { kind: "test_run" }> = {
    kind: "test_run",
    seq: nextSeq(session),
    at: clock.now(),
    id,
    machineId: input.machineId,
    tool: input.tool,
    result: input.result,
  };
  return ok({ session: { ...session, events: appended(session.events, [event]) }, event });
}

export function getSnapshot(session: Session, actorId: ActorId): Result<SnapshotView, ErrorOf<"actor_missing">> {
  const actor = session.actors.get(actorId);
  if (!actor) return err({ code: "actor_missing", actorId });
  return ok(actor.snapshot);
}

/** The in-process door for the floor and later PRs. Not reachable from a tool. */
export function getMachine(session: Session, machineId: MachineId): Result<AnyStateMachine, ErrorOf<"machine_missing">> {
  const machine = session.machines.get(machineId);
  if (!machine) return err({ code: "machine_missing", machineId });
  return ok(machine.machine);
}

export function listActors(session: Session): LiveActor[] {
  return [...session.actors.values()];
}

export function listMachines(session: Session): MachineSummary[] {
  return [...session.machines.values()].map((entry) => ({ id: entry.id, config: entry.machine.config }));
}

export function getInspectEvents(session: Session, query: InspectQuery = {}): InspectEvent[] {
  const filtered = session.events.filter(
    (event) =>
      (query.actorId === undefined || ("actorId" in event && event.actorId === query.actorId)) &&
      (query.since === undefined || event.seq > query.since),
  );
  return query.limit === undefined ? filtered : filtered.slice(0, query.limit);
}

function appended(events: readonly InspectEvent[], next: InspectEvent[]): InspectEvent[] {
  const all = [...events, ...next];
  return all.length > INSPECT_LIMIT ? all.slice(-INSPECT_LIMIT) : all;
}

/** Portable Session: configs, live actors, and the inspect trail. No compiled machines. */
export type SessionWire = {
  readonly machines: readonly MachineSummary[];
  readonly actors: readonly LiveActor[];
  readonly events: readonly InspectEvent[];
};

export type FromWireError =
  | RegisterMachineError
  | ErrorOf<"machine_missing">
  | ErrorOf<"actor_conflict">;

export function toWire(session: Session): SessionWire {
  return {
    machines: listMachines(session),
    actors: listActors(session),
    events: getInspectEvents(session),
  };
}

/**
 * Rebuild a Session from a wire value. Machines are recompiled; actors and events
 * are restored as-is so entry actions do not run again.
 */
export function fromWire(wire: SessionWire): Result<Session, FromWireError> {
  let session = emptySession();
  for (const machine of wire.machines) {
    const registered = registerMachine(session, { id: machine.id, config: machine.config });
    if (!registered.ok) return registered;
    session = registered.value.session;
  }
  const actors = new Map<ActorId, LiveActor>();
  for (const actor of wire.actors) {
    if (!session.machines.has(actor.machineId)) {
      return err({ code: "machine_missing", machineId: actor.machineId });
    }
    if (actors.has(actor.id)) {
      return err({ code: "actor_conflict", actorId: actor.id, machineId: actor.machineId });
    }
    actors.set(actor.id, actor);
  }
  const events =
    wire.events.length > INSPECT_LIMIT ? wire.events.slice(-INSPECT_LIMIT) : [...wire.events];
  return ok({ ...session, actors, events });
}

function ok<T>(value: T): Ok<T> {
  return { ok: true, value };
}

function err<E>(error: E): Err<E> {
  return { ok: false, error };
}
