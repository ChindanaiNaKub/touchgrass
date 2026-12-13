import { actorId, machineId, type ActorId, type MachineId } from "./ids.ts";
import type { MachineConfig } from "./machine.ts";
import type { ActorEvent, SnapshotView } from "./snapshot.ts";
import type {
  CreateActorInput,
  InspectEvent,
  InspectQuery,
  LiveActor,
  MachineSummary,
  ParseError,
  RegisterMachineInput,
  Result,
  SessionWire,
} from "./session.ts";

/**
 * The only module that accepts `unknown`. It checks shape, not meaning:
 * config contents are compileMachine's job and fail as machine_invalid.
 */

export function parseRegisterMachineInput(
  value: unknown,
): Result<RegisterMachineInput, ParseError> {
  if (!isRecord(value)) return fail("", "expected an object");
  const id = parseMachineId(value.id, "id");
  if (!id.ok) return id;
  if (!isRecord(value.config)) return fail("config", "expected an object");
  return { ok: true, value: { id: id.value, config: value.config as MachineConfig } };
}

export function parseCreateActorInput(value: unknown): Result<CreateActorInput, ParseError> {
  if (!isRecord(value)) return fail("", "expected an object");
  const machine = parseMachineId(value.machineId, "machineId");
  if (!machine.ok) return machine;
  if (value.id === undefined) {
    return { ok: true, value: { machineId: machine.value, input: value.input } };
  }
  const id = parseActorId(value.id, "id");
  if (!id.ok) return id;
  return { ok: true, value: { id: id.value, machineId: machine.value, input: value.input } };
}

export function parseSendInput(
  value: unknown,
): Result<{ actorId: ActorId; event: ActorEvent }, ParseError> {
  if (!isRecord(value)) return fail("", "expected an object");
  const id = parseActorId(value.actorId, "actorId");
  if (!id.ok) return id;
  if (!isRecord(value.event)) return fail("event", "expected an object");
  const type = value.event.type;
  if (typeof type !== "string" || type.trim().length === 0) {
    return fail("event.type", "expected a non-empty string");
  }
  return { ok: true, value: { actorId: id.value, event: { ...value.event, type } } };
}

export function parseInspectQuery(value: unknown): Result<InspectQuery, ParseError> {
  if (value === undefined || value === null) return { ok: true, value: {} };
  if (!isRecord(value)) return fail("", "expected an object");
  const query: { since?: number; limit?: number; actorId?: ActorId } = {};
  const since = parseCount(value.since, "since");
  if (!since.ok) return since;
  query.since = since.value;
  const limit = parseCount(value.limit, "limit");
  if (!limit.ok) return limit;
  query.limit = limit.value;
  if (value.actorId !== undefined) {
    const id = parseActorId(value.actorId, "actorId");
    if (!id.ok) return id;
    query.actorId = id.value;
  }
  return { ok: true, value: query };
}

/** Shape-check a persisted Session before fromWire recompiles machines. */
export function parseSessionWire(value: unknown): Result<SessionWire, ParseError> {
  if (!isRecord(value)) return fail("", "expected an object");
  if (!Array.isArray(value.machines)) return fail("machines", "expected an array");
  if (!Array.isArray(value.actors)) return fail("actors", "expected an array");
  if (!Array.isArray(value.events)) return fail("events", "expected an array");

  const machines: MachineSummary[] = [];
  for (let i = 0; i < value.machines.length; i += 1) {
    const row = value.machines[i];
    if (!isRecord(row)) return fail(`machines[${i}]`, "expected an object");
    const id = parseMachineId(row.id, `machines[${i}].id`);
    if (!id.ok) return id;
    if (!isRecord(row.config)) return fail(`machines[${i}].config`, "expected an object");
    machines.push({ id: id.value, config: row.config as MachineConfig });
  }

  const actors: LiveActor[] = [];
  for (let i = 0; i < value.actors.length; i += 1) {
    const row = value.actors[i];
    if (!isRecord(row)) return fail(`actors[${i}]`, "expected an object");
    const id = parseActorId(row.id, `actors[${i}].id`);
    if (!id.ok) return id;
    const machine = parseMachineId(row.machineId, `actors[${i}].machineId`);
    if (!machine.ok) return machine;
    const snapshot = parseSnapshotView(row.snapshot, `actors[${i}].snapshot`);
    if (!snapshot.ok) return snapshot;
    actors.push({ id: id.value, machineId: machine.value, snapshot: snapshot.value });
  }

  const events: InspectEvent[] = [];
  for (let i = 0; i < value.events.length; i += 1) {
    const parsed = parseInspectEvent(value.events[i], `events[${i}]`);
    if (!parsed.ok) return parsed;
    events.push(parsed.value);
  }

  return { ok: true, value: { machines, actors, events } };
}

function parseSnapshotView(value: unknown, path: string): Result<SnapshotView, ParseError> {
  if (!isRecord(value)) return fail(path, "expected an object");
  if (!Array.isArray(value.active)) return fail(`${path}.active`, "expected an array");
  if (!isRecord(value.context)) return fail(`${path}.context`, "expected an object");
  if (!Array.isArray(value.tags)) return fail(`${path}.tags`, "expected an array");
  if (value.value === undefined) return fail(`${path}.value`, "expected a state value");
  const active = value.active.filter((entry): entry is string => typeof entry === "string");
  if (active.length !== value.active.length) return fail(`${path}.active`, "expected string paths");
  const tags = value.tags.filter((entry): entry is string => typeof entry === "string");
  if (tags.length !== value.tags.length) return fail(`${path}.tags`, "expected string tags");
  const body = {
    value: value.value as SnapshotView["value"],
    active,
    context: value.context,
    tags,
  };
  if (value.status === "active") return { ok: true, value: { ...body, status: "active" } };
  if (value.status === "done") return { ok: true, value: { ...body, status: "done", output: value.output } };
  if (value.status === "error") {
    if (typeof value.error !== "string") return fail(`${path}.error`, "expected a string");
    return { ok: true, value: { ...body, status: "error", error: value.error } };
  }
  return fail(`${path}.status`, "expected active, done, or error");
}

function parseInspectEvent(value: unknown, path: string): Result<InspectEvent, ParseError> {
  if (!isRecord(value)) return fail(path, "expected an object");
  const seq = parseCount(value.seq, `${path}.seq`);
  if (!seq.ok) return seq;
  if (seq.value === undefined) return fail(`${path}.seq`, "expected a whole number");
  const at = parseCount(value.at, `${path}.at`);
  if (!at.ok) return at;
  if (at.value === undefined) return fail(`${path}.at`, "expected a whole number");
  const actor = parseActorId(value.actorId, `${path}.actorId`);
  if (!actor.ok) return actor;

  if (value.kind === "actor") {
    const machine = parseMachineId(value.machineId, `${path}.machineId`);
    if (!machine.ok) return machine;
    const snapshot = parseSnapshotView(value.snapshot, `${path}.snapshot`);
    if (!snapshot.ok) return snapshot;
    return {
      ok: true,
      value: {
        kind: "actor",
        seq: seq.value,
        at: at.value,
        actorId: actor.value,
        machineId: machine.value,
        snapshot: snapshot.value,
      },
    };
  }
  if (value.kind === "snapshot") {
    const snapshot = parseSnapshotView(value.snapshot, `${path}.snapshot`);
    if (!snapshot.ok) return snapshot;
    return {
      ok: true,
      value: {
        kind: "snapshot",
        seq: seq.value,
        at: at.value,
        actorId: actor.value,
        snapshot: snapshot.value,
      },
    };
  }
  if (value.kind === "event") {
    if (!isRecord(value.event)) return fail(`${path}.event`, "expected an object");
    const type = value.event.type;
    if (typeof type !== "string" || type.trim().length === 0) {
      return fail(`${path}.event.type`, "expected a non-empty string");
    }
    let source: ActorId | null = null;
    if (value.source !== null && value.source !== undefined) {
      const parsed = parseActorId(value.source, `${path}.source`);
      if (!parsed.ok) return parsed;
      source = parsed.value;
    }
    return {
      ok: true,
      value: {
        kind: "event",
        seq: seq.value,
        at: at.value,
        actorId: actor.value,
        event: { ...value.event, type },
        source,
      },
    };
  }
  return fail(`${path}.kind`, "expected actor, event, or snapshot");
}

function parseMachineId(raw: unknown, path: string): Result<MachineId, ParseError> {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return fail(path, "expected a non-empty string");
  }
  return { ok: true, value: machineId(raw) };
}

function parseActorId(raw: unknown, path: string): Result<ActorId, ParseError> {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return fail(path, "expected a non-empty string");
  }
  return { ok: true, value: actorId(raw) };
}

function parseCount(raw: unknown, path: string): Result<number | undefined, ParseError> {
  if (raw === undefined) return { ok: true, value: undefined };
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0) {
    return fail(path, "expected a whole number");
  }
  return { ok: true, value: raw };
}

function fail(path: string, message: string): Result<never, ParseError> {
  return { ok: false, error: { code: "bad_input", path, message } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
