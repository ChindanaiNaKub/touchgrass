import { expect, test } from "bun:test";
import { actorId, machineId, testRunId } from "./ids.ts";
import type { MachineConfig } from "./machine.ts";
import { parseSessionWire } from "./parse.ts";
import {
  createActor,
  emptySession,
  fromWire,
  getSnapshot,
  listActors,
  recordTestRun,
  registerMachine,
  send,
  toWire,
} from "./session.ts";

const toggle: MachineConfig = {
  id: "toggle",
  initial: "off",
  states: {
    off: { on: { TOGGLE: "on" } },
    on: { on: { TOGGLE: "off" } },
  },
};

test("toWire and fromWire round-trip machines, actors, and events", () => {
  const registered = registerMachine(emptySession(), { id: machineId("toggle"), config: toggle });
  if (!registered.ok) throw new Error("register failed");
  const created = createActor(registered.value.session, {
    id: actorId("lamp"),
    machineId: machineId("toggle"),
  });
  if (!created.ok) throw new Error("create failed");
  const sent = send(created.value.session, actorId("lamp"), { type: "TOGGLE" });
  if (!sent.ok) throw new Error("send failed");

  const wire = toWire(sent.value.session);
  expect(JSON.parse(JSON.stringify(wire))).toEqual(wire);

  const restored = fromWire(wire);
  expect(restored.ok).toBe(true);
  if (!restored.ok) throw new Error("fromWire failed");
  expect(toWire(restored.value)).toEqual(wire);

  const snap = getSnapshot(restored.value, actorId("lamp"));
  expect(snap.ok).toBe(true);
  if (snap.ok) expect(snap.value.value).toBe("on");

  const again = send(restored.value, actorId("lamp"), { type: "TOGGLE" });
  expect(again.ok).toBe(true);
  if (again.ok) expect(again.value.snapshot.value).toBe("off");
});

test("parseSessionWire then fromWire rebuilds a session", () => {
  const registered = registerMachine(emptySession(), { id: machineId("toggle"), config: toggle });
  if (!registered.ok) throw new Error("register failed");
  const created = createActor(registered.value.session, {
    id: actorId("lamp"),
    machineId: machineId("toggle"),
  });
  if (!created.ok) throw new Error("create failed");
  const raw = JSON.parse(JSON.stringify(toWire(created.value.session)));
  const parsed = parseSessionWire(raw);
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) throw new Error("parse failed");
  const session = fromWire(parsed.value);
  expect(session.ok).toBe(true);
  if (!session.ok) throw new Error("fromWire failed");
  expect(listActors(session.value).map((actor) => actor.id)).toEqual([actorId("lamp")]);
});

test("a test run survives the wire round trip with its counterexample", () => {
  const registered = registerMachine(emptySession(), { id: machineId("toggle"), config: toggle });
  if (!registered.ok) throw new Error("register failed");
  const recorded = recordTestRun(registered.value.session, {
    id: testRunId("run-9"),
    machineId: machineId("toggle"),
    tool: "property_test",
    result: {
      ok: false,
      error: {
        code: "counterexample",
        events: [{ type: "TOGGLE" }],
        expected: "on",
        actual: "off",
      },
    },
  });
  if (!recorded.ok) throw new Error("record failed");

  const raw = JSON.parse(JSON.stringify(toWire(recorded.value.session)));
  const parsed = parseSessionWire(raw);
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) throw new Error("parse failed");
  const restored = fromWire(parsed.value);
  expect(restored.ok).toBe(true);
  if (!restored.ok) throw new Error("fromWire failed");
  expect(toWire(restored.value).events).toEqual(raw.events);
  expect(toWire(restored.value).events.at(-1)).toEqual({
    kind: "test_run",
    seq: 1,
    at: recorded.value.event.at,
    id: testRunId("run-9"),
    machineId: machineId("toggle"),
    tool: "property_test",
    result: {
      ok: false,
      error: {
        code: "counterexample",
        events: [{ type: "TOGGLE" }],
        expected: "on",
        actual: "off",
      },
    },
  });
});

test("parseSessionWire rejects a stored counterexample without expected", () => {
  const bad = parseSessionWire({
    machines: [],
    actors: [],
    events: [
      {
        kind: "test_run",
        seq: 1,
        at: 10,
        id: "run-1",
        machineId: "toggle",
        tool: "property_test",
        result: {
          ok: false,
          error: { code: "counterexample", events: [{ type: "TOGGLE" }], actual: "off" },
        },
      },
    ],
  });
  expect(bad.ok).toBe(false);
  if (!bad.ok) expect(bad.error.path).toBe("events[0].result.error.expected");
});

test("fromWire rejects an actor whose machine is missing", () => {
  const result = fromWire({
    machines: [],
    actors: [
      {
        id: actorId("orphan"),
        machineId: machineId("missing"),
        snapshot: { status: "active", value: "off", active: ["off"], context: {}, tags: [] },
      },
    ],
    events: [],
  });
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error.code).toBe("machine_missing");
});

test("parseSessionWire names bad fields", () => {
  const bad = parseSessionWire({ machines: [], actors: "nope", events: [] });
  expect(bad.ok).toBe(false);
  if (!bad.ok) {
    expect(bad.error.code).toBe("bad_input");
    expect(bad.error.path).toBe("actors");
  }
});
