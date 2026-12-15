import { expect, test } from "bun:test";
import type { MachineConfig } from "../domain/machine.ts";
import {
  createActor,
  emptySession,
  registerMachine,
  send,
  type InspectEvent,
} from "../domain/session.ts";
import { actorId, machineId, testRunId } from "../domain/ids.ts";
import {
  activeSet,
  activeStateId,
  counterexampleHighlight,
  layoutGraph,
  projectFloor,
  testRunsOf,
  trailOf,
} from "./graph.ts";

const light: MachineConfig = {
  id: "light",
  initial: "red",
  states: {
    red: { on: { NEXT: "yellow" } },
    yellow: { on: { NEXT: "green" } },
    green: { on: { NEXT: "red", STOP: "off" } },
    off: { type: "final" },
  },
};

test("layoutGraph places states and traces edges from the config", () => {
  const graph = layoutGraph(light);
  expect(graph.initial).toBe("red");
  expect(graph.nodes.map((node) => node.id).sort()).toEqual(["green", "off", "red", "yellow"]);
  expect(graph.edges).toContainEqual(
    expect.objectContaining({ from: "red", event: "NEXT", to: "yellow" }),
  );
  expect(graph.edges).toContainEqual(
    expect.objectContaining({ from: "green", event: "STOP", to: "off" }),
  );
  for (const edge of graph.edges) {
    expect(edge.d.startsWith("M ")).toBe(true);
    expect(edge.key).toBe(`${edge.from}->${edge.to}:${edge.event}`);
  }
});

test("activeSet and activeStateId follow the snapshot leaves", () => {
  const active = activeSet({
    status: "active",
    value: { review: "notes" },
    active: ["review.notes"],
    context: {},
    tags: [],
  });
  expect(active.has("review")).toBe(true);
  expect(active.has("notes")).toBe(true);
  expect(active.has("review.notes")).toBe(true);
  expect(
    activeStateId({
      status: "active",
      value: { review: "notes" },
      active: ["review.notes"],
      context: {},
      tags: [],
    }),
  ).toBe("notes");
});

test("projectFloor highlights the live actor state and builds a trail", () => {
  let session = emptySession();
  const registered = registerMachine(session, { id: machineId("light"), config: light });
  if (!registered.ok) throw new Error("register");
  session = registered.value.session;
  const created = createActor(session, {
    machineId: machineId("light"),
    id: actorId("a1"),
  });
  if (!created.ok) throw new Error("create");
  session = created.value.session;
  const first = send(session, actorId("a1"), { type: "NEXT" });
  if (!first.ok) throw new Error("send1");
  session = first.value.session;
  const second = send(session, actorId("a1"), { type: "NEXT" });
  if (!second.ok) throw new Error("send2");
  session = second.value.session;

  const floor = projectFloor(
    [{ id: machineId("light"), config: light }],
    [...session.actors.values()],
    session.events,
  );
  expect(floor.activeState).toBe("green");
  expect(floor.active.has("green")).toBe(true);
  expect(floor.graph?.nodes.some((node) => node.id === "green")).toBe(true);
  expect(floor.trail.some((line) => line.text.startsWith("NEXT →"))).toBe(true);
  expect(floor.trail.at(-1)?.text).toContain("green");
});

test("projectFloor shows the most recently active actor by default", () => {
  const condition: MachineConfig = {
    id: "condition",
    initial: "fit",
    states: {
      fit: { on: { WEAR: "resting", INJURE: "injured" } },
      resting: { on: { INJURE: "injured", REST: "fit" } },
      injured: { on: { REST: "fit" } },
    },
  };
  let session = emptySession();
  const regLight = registerMachine(session, { id: machineId("light"), config: light });
  if (!regLight.ok) throw new Error("register light");
  session = regLight.value.session;
  const lamp = createActor(session, { machineId: machineId("light"), id: actorId("lamp") });
  if (!lamp.ok) throw new Error("create lamp");
  session = lamp.value.session;
  const moved = send(session, actorId("lamp"), { type: "NEXT" });
  if (!moved.ok) throw new Error("send lamp");
  session = moved.value.session;
  const regCondition = registerMachine(session, {
    id: machineId("condition"),
    config: condition,
  });
  if (!regCondition.ok) throw new Error("register condition");
  session = regCondition.value.session;
  const disciple = createActor(session, {
    machineId: machineId("condition"),
    id: actorId("disciple"),
  });
  if (!disciple.ok) throw new Error("create disciple");
  session = disciple.value.session;
  const worn = send(session, actorId("disciple"), { type: "WEAR" });
  if (!worn.ok) throw new Error("send disciple");
  session = worn.value.session;

  const floor = projectFloor(
    [
      { id: machineId("light"), config: light },
      { id: machineId("condition"), config: condition },
    ],
    [...session.actors.values()],
    session.events,
  );
  expect(floor.actor?.id).toBe(actorId("disciple"));
  expect(floor.machine?.id).toBe(machineId("condition"));
  expect(floor.activeState).toBe("resting");

  const pinned = projectFloor(
    [
      { id: machineId("light"), config: light },
      { id: machineId("condition"), config: condition },
    ],
    [...session.actors.values()],
    session.events,
    actorId("lamp"),
  );
  expect(pinned.actor?.id).toBe(actorId("lamp"));
  expect(pinned.activeState).toBe("yellow");
});

const toggle: MachineConfig = {
  id: "toggle",
  initial: "off",
  states: {
    off: { on: { TOGGLE: "on" } },
    on: { on: { TOGGLE: "off" } },
  },
};

function failRun(seq: number, events: readonly { type: string }[]): InspectEvent {
  return {
    kind: "test_run",
    seq,
    at: seq,
    id: testRunId(`r${seq}`),
    machineId: machineId("toggle"),
    tool: "property_test",
    result: {
      ok: false,
      error: { code: "counterexample", events, expected: "on", actual: "off" },
    },
  };
}

function passRun(seq: number): InspectEvent {
  return {
    kind: "test_run",
    seq,
    at: seq,
    id: testRunId(`r${seq}`),
    machineId: machineId("toggle"),
    tool: "test_paths",
    result: { ok: true, coverage: { paths: 2, states: ["off", "on"], transitions: [] } },
  };
}

test("testRunsOf returns runs newest first and caps the list", () => {
  const events: InspectEvent[] = [
    failRun(1, [{ type: "TOGGLE" }]),
    { kind: "event", seq: 2, at: 2, actorId: actorId("a1"), event: { type: "TOGGLE" }, source: null },
    passRun(3),
    failRun(4, [{ type: "TOGGLE" }]),
  ];
  expect(testRunsOf(events).map((run) => run.seq)).toEqual([4, 3, 1]);
  expect(testRunsOf(events, 2).map((run) => run.seq)).toEqual([4, 3]);
});

test("counterexampleHighlight walks states and edges from the initial state", () => {
  const run = failRun(1, [{ type: "TOGGLE" }, { type: "TOGGLE" }]);
  if (run.kind !== "test_run") throw new Error("run");
  const highlight = counterexampleHighlight(run, toggle);
  expect([...highlight.states].sort()).toEqual(["off", "on"]);
  expect([...highlight.edges].sort()).toEqual(["off->on:TOGGLE", "on->off:TOGGLE"]);
});

test("counterexampleHighlight is empty for a pass and stops at an illegal event", () => {
  const pass = passRun(1);
  if (pass.kind !== "test_run") throw new Error("pass");
  expect(counterexampleHighlight(pass, toggle)).toEqual({
    states: new Set(),
    edges: new Set(),
  });

  const illegal = failRun(2, [{ type: "TOGGLE" }, { type: "BOGUS" }, { type: "TOGGLE" }]);
  if (illegal.kind !== "test_run") throw new Error("illegal");
  const highlight = counterexampleHighlight(illegal, toggle);
  expect([...highlight.edges]).toEqual(["off->on:TOGGLE"]);
  expect([...highlight.states].sort()).toEqual(["off", "on"]);
});

test("projectFloor draws the run machine with no actor and defaults to the newest fail", () => {
  const events: InspectEvent[] = [failRun(1, [{ type: "TOGGLE" }]), passRun(2)];
  const floor = projectFloor([{ id: machineId("toggle"), config: toggle }], [], events);
  expect(floor.selectedRun?.seq).toBe(1);
  expect(floor.graph?.nodes.map((node) => node.id).sort()).toEqual(["off", "on"]);
  expect(floor.cexStates).toEqual(new Set(["off", "on"]));
  expect(floor.cexEdges).toEqual(new Set(["off->on:TOGGLE"]));
  expect(floor.trail.some((line) => line.kind === "test_run")).toBe(false);

  const selected = projectFloor(
    [{ id: machineId("toggle"), config: toggle }],
    [],
    events,
    undefined,
    testRunId("r2"),
  );
  expect(selected.selectedRun?.seq).toBe(2);
  expect(selected.cexStates.size).toBe(0);
  expect(selected.cexEdges.size).toBe(0);
});

test("trailOf merges an event with the snapshot it caused", () => {
  const snap = (value: string) => ({
    status: "active" as const,
    value,
    active: [value],
    context: {},
    tags: [],
  });
  const events: InspectEvent[] = [
    { kind: "actor", seq: 1, at: 1, actorId: actorId("a1"), machineId: machineId("condition"), snapshot: snap("fit") },
    { kind: "event", seq: 2, at: 2, actorId: actorId("a1"), event: { type: "WEAR" }, source: null },
    { kind: "snapshot", seq: 3, at: 2, actorId: actorId("a1"), snapshot: snap("resting") },
    { kind: "event", seq: 4, at: 3, actorId: actorId("a1"), event: { type: "REST" }, source: null },
    { kind: "snapshot", seq: 5, at: 3, actorId: actorId("a1"), snapshot: snap("fit") },
  ];
  const lines = trailOf(events);
  expect(lines.map((line) => line.text)).toEqual(["actor a1 · fit", "WEAR → resting", "REST → fit"]);
  expect(lines.map((line) => line.kind)).toEqual(["actor", "event", "event"]);
  expect(lines.map((line) => line.seq)).toEqual([1, 3, 5]);
});

test("layoutGraph separates parallel and reverse edge labels", () => {
  const dup: MachineConfig = {
    id: "dup",
    initial: "a",
    states: {
      a: { on: { X: "b", Y: "b" } },
      b: { on: { Z: "a" } },
    },
  };
  const graph = layoutGraph(dup);
  expect(new Set(graph.edges.map((edge) => edge.d)).size).toBe(3);
  expect(new Set(graph.edges.map((edge) => edge.text.y)).size).toBe(3);
});

test("trailOf keeps the newest lines within the limit", () => {
  const events: InspectEvent[] = Array.from({ length: 5 }, (_, index) => ({
    kind: "event",
    seq: index + 1,
    at: 1000 + index,
    actorId: actorId("a1"),
    event: { type: `E${index}` },
    source: null,
  }));
  const lines = trailOf(events, 3);
  expect(lines).toHaveLength(3);
  expect(lines.map((line) => line.text)).toEqual(["E2", "E3", "E4"]);
});
