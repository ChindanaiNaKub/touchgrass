import {
  actorId,
  machineId,
  testRunId,
  type ActorId,
  type MachineId,
  type TestRunId,
} from "./ids.ts";
import type {
  ActorEvent as TestActorEvent,
  TestCoverage,
  TestModelError,
  TestModelResult,
} from "../test-model/types.ts";
import type { MachineConfig } from "./machine.ts";
import type { ActorEvent, SnapshotView } from "./snapshot.ts";
import type {
  CreateActorInput,
  InspectEvent,
  InspectQuery,
  LiveActor,
  MachineSummary,
  ParseError,
  RecordTestRunInput,
  RegisterMachineInput,
  Result,
  SessionWire,
  TestRunTool,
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

export function parseRecordTestRunInput(
  value: unknown,
): Result<RecordTestRunInput, ParseError> {
  if (!isRecord(value)) return fail("", "expected an object");
  const machine = parseMachineId(value.machineId, "machineId");
  if (!machine.ok) return machine;
  const tool = parseTestRunTool(value.tool, "tool");
  if (!tool.ok) return tool;
  const result = parseTestModelResult(value.result, "result");
  if (!result.ok) return result;
  const input: {
    id?: TestRunId;
    machineId: MachineId;
    tool: TestRunTool;
    result: TestModelResult;
  } = { machineId: machine.value, tool: tool.value, result: result.value };
  if (value.id !== undefined) {
    const id = parseTestRunId(value.id, "id");
    if (!id.ok) return id;
    input.id = id.value;
  }
  return { ok: true, value: input };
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
  if (value.kind === "test_run") {
    const id = parseTestRunId(value.id, `${path}.id`);
    if (!id.ok) return id;
    const machine = parseMachineId(value.machineId, `${path}.machineId`);
    if (!machine.ok) return machine;
    const tool = parseTestRunTool(value.tool, `${path}.tool`);
    if (!tool.ok) return tool;
    const result = parseTestModelResult(value.result, `${path}.result`);
    if (!result.ok) return result;
    return {
      ok: true,
      value: {
        kind: "test_run",
        seq: seq.value,
        at: at.value,
        id: id.value,
        machineId: machine.value,
        tool: tool.value,
        result: result.value,
      },
    };
  }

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
  return fail(`${path}.kind`, "expected actor, event, snapshot, or test_run");
}

function parseTestRunTool(raw: unknown, path: string): Result<TestRunTool, ParseError> {
  if (raw === "test_paths" || raw === "property_test") return { ok: true, value: raw };
  return fail(path, "expected test_paths or property_test");
}

function parseTestModelResult(value: unknown, path: string): Result<TestModelResult, ParseError> {
  if (!isRecord(value)) return fail(path, "expected an object");
  if (value.ok === true) {
    const coverage = parseTestCoverage(value.coverage, `${path}.coverage`);
    if (!coverage.ok) return coverage;
    return { ok: true, value: { ok: true, coverage: coverage.value } };
  }
  if (value.ok === false) {
    const error = parseTestModelError(value.error, `${path}.error`);
    if (!error.ok) return error;
    return { ok: true, value: { ok: false, error: error.value } };
  }
  return fail(`${path}.ok`, "expected true or false");
}

function parseTestCoverage(value: unknown, path: string): Result<TestCoverage, ParseError> {
  if (!isRecord(value)) return fail(path, "expected an object");
  const paths = parseCount(value.paths, `${path}.paths`);
  if (!paths.ok) return paths;
  if (paths.value === undefined) return fail(`${path}.paths`, "expected a whole number");
  const states = parseStringList(value.states, `${path}.states`);
  if (!states.ok) return states;
  const transitions = parseStringList(value.transitions, `${path}.transitions`);
  if (!transitions.ok) return transitions;
  const coverage: { paths: number; states: string[]; transitions: string[]; runs?: number } = {
    paths: paths.value,
    states: states.value,
    transitions: transitions.value,
  };
  if (value.runs !== undefined) {
    const runs = parseCount(value.runs, `${path}.runs`);
    if (!runs.ok) return runs;
    if (runs.value === undefined) return fail(`${path}.runs`, "expected a whole number");
    coverage.runs = runs.value;
  }
  return { ok: true, value: coverage };
}

function parseTestModelError(value: unknown, path: string): Result<TestModelError, ParseError> {
  if (!isRecord(value)) return fail(path, "expected an object");
  if (value.code === "counterexample") {
    if (!Array.isArray(value.events)) return fail(`${path}.events`, "expected an array");
    if (!("expected" in value)) return fail(`${path}.expected`, "expected a value");
    if (!("actual" in value)) return fail(`${path}.actual`, "expected a value");
    const events: TestActorEvent[] = [];
    for (let i = 0; i < value.events.length; i += 1) {
      const entry = value.events[i];
      if (!isRecord(entry)) return fail(`${path}.events[${i}]`, "expected an object");
      const type = entry.type;
      if (typeof type !== "string" || type.trim().length === 0) {
        return fail(`${path}.events[${i}].type`, "expected a non-empty string");
      }
      events.push({ ...entry, type });
    }
    if (value.path !== undefined && typeof value.path !== "string") {
      return fail(`${path}.path`, "expected a string");
    }
    const error: TestModelError = {
      code: "counterexample",
      events,
      expected: value.expected,
      actual: value.actual,
      ...(typeof value.path === "string" ? { path: value.path } : {}),
    };
    return { ok: true, value: error };
  }
  if (value.code === "bad_input") {
    if (typeof value.path !== "string") return fail(`${path}.path`, "expected a string");
    if (typeof value.message !== "string") return fail(`${path}.message`, "expected a string");
    return { ok: true, value: { code: "bad_input", path: value.path, message: value.message } };
  }
  if (value.code === "machine_invalid" || value.code === "sut_invalid") {
    if (typeof value.message !== "string") return fail(`${path}.message`, "expected a string");
    return { ok: true, value: { code: value.code, message: value.message } };
  }
  return fail(`${path}.code`, "expected counterexample, bad_input, machine_invalid, or sut_invalid");
}

function parseStringList(value: unknown, path: string): Result<string[], ParseError> {
  if (!Array.isArray(value)) return fail(path, "expected an array");
  const out = value.filter((entry): entry is string => typeof entry === "string");
  if (out.length !== value.length) return fail(path, "expected strings");
  return { ok: true, value: out };
}

function parseTestRunId(raw: unknown, path: string): Result<TestRunId, ParseError> {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return fail(path, "expected a non-empty string");
  }
  return { ok: true, value: testRunId(raw) };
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
