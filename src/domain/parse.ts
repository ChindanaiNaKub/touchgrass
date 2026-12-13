import { actorId, machineId, type ActorId, type MachineId } from "./ids.ts";
import type { MachineConfig } from "./machine.ts";
import type { ActorEvent } from "./snapshot.ts";
import type {
  CreateActorInput,
  InspectQuery,
  ParseError,
  RegisterMachineInput,
  Result,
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
