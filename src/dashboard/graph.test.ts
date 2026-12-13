import { expect, test } from "bun:test";
import type { MachineConfig } from "../domain/machine.ts";
import {
  createActor,
  emptySession,
  registerMachine,
  send,
  type InspectEvent,
} from "../domain/session.ts";
import { actorId, machineId } from "../domain/ids.ts";
import {
  activeSet,
  activeStateId,
  layoutGraph,
  projectFloor,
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
  expect(floor.trail.some((line) => line.text === "NEXT")).toBe(true);
  expect(floor.trail.at(-1)?.text).toContain("green");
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
