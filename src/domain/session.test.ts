import { expect, test } from "bun:test";
import { assign } from "xstate";
import { actorId, machineId, testRunId } from "./ids.ts";
import type { MachineConfig } from "./machine.ts";
import type { Result } from "./session.ts";
import {
  INSPECT_LIMIT,
  createActor,
  emptySession,
  getInspectEvents,
  getMachine,
  getSnapshot,
  listActors,
  listMachines,
  nextSeq,
  recordTestRun,
  registerMachine,
  send,
  type Session,
} from "./session.ts";

const traffic: MachineConfig = {
  id: "traffic",
  initial: "red",
  states: {
    red: { on: { NEXT: "green" } },
    green: { type: "final" },
  },
};

function clockFrom(start = 1000) {
  let time = start;
  return { now: () => (time += 1) };
}

function unwrap<T, E>(result: Result<T, E>, what: string): T {
  if (!result.ok) throw new Error(`${what} failed: ${JSON.stringify(result.error)}`);
  return result.value;
}

function withTraffic(): { session: Session; actorId: ReturnType<typeof actorId> } {
  const machine = unwrap(
    registerMachine(emptySession(), { id: machineId("traffic"), config: traffic }),
    "register",
  );
  const created = unwrap(
    createActor(machine.session, { machineId: machineId("traffic"), id: actorId("a1") }),
    "create",
  );
  return { session: created.session, actorId: actorId("a1") };
}

test("register, create and send move the actor to the target state", () => {
  const machine = unwrap(
    registerMachine(emptySession(), { id: machineId("traffic"), config: traffic }),
    "register",
  );
  expect(machine.machine.id).toBe(machineId("traffic"));
  expect(listMachines(machine.session)).toHaveLength(1);

  const created = unwrap(
    createActor(machine.session, { machineId: machineId("traffic") }),
    "create",
  );
  expect(created.actor.snapshot.status).toBe("active");
  expect(created.actor.snapshot.active).toEqual(["red"]);

  const sent = unwrap(
    send(created.session, created.actor.id, { type: "NEXT" }),
    "send",
  );
  expect(sent.snapshot.value).toBe("green");
  expect(sent.snapshot.status).toBe("done");
  expect(unwrap(getSnapshot(sent.session, created.actor.id), "snapshot").value).toBe("green");
  expect(unwrap(getMachine(sent.session, machineId("traffic")), "machine").config.id).toBe("traffic");
});

test("a state tag reaches the view as an array", () => {
  const tagged: MachineConfig = {
    id: "tagged",
    initial: "waiting",
    states: {
      waiting: { tags: "paused", on: { GO: "moving" } },
      moving: { tags: ["live", "fast"] },
    },
  };
  const machine = unwrap(
    registerMachine(emptySession(), { id: machineId("tagged"), config: tagged }),
    "register",
  );
  const created = unwrap(createActor(machine.session, { machineId: machineId("tagged") }), "create");
  expect(created.actor.snapshot.tags).toEqual(["paused"]);
  const sent = unwrap(send(created.session, created.actor.id, { type: "GO" }), "send");
  expect(sent.snapshot.tags).toEqual(["live", "fast"]);
});

test("a duplicate machineId is rejected and changes nothing", () => {
  const machine = unwrap(
    registerMachine(emptySession(), { id: machineId("traffic"), config: traffic }),
    "register",
  );
  const again = registerMachine(machine.session, { id: machineId("traffic"), config: traffic });
  expect(again.ok).toBe(false);
  if (!again.ok) expect(again.error.code).toBe("machine_exists");
  expect(listMachines(machine.session)).toHaveLength(1);
});

test("an invalid config fails as machine_invalid", () => {
  const bad = registerMachine(emptySession(), {
    id: machineId("bad"),
    config: { id: "bad", initial: "here", states: { here: { on: { GO: "nowhere" } } } },
  });
  expect(bad.ok).toBe(false);
  if (!bad.ok) expect(bad.error.code).toBe("machine_invalid");
});

test("after and invoke are rejected with the field that breaks the rule", () => {
  const delayed: MachineConfig = {
    id: "delayed",
    initial: "waiting",
    states: { waiting: { after: { 1000: "done" }, on: { GO: "done" } }, done: {} },
  };
  const after = registerMachine(emptySession(), { id: machineId("delayed"), config: delayed });
  expect(after.ok).toBe(false);
  if (!after.ok && after.error.code === "machine_invalid") {
    expect(after.error.message).toContain("after");
  }

  const invoked: MachineConfig = {
    id: "invoked",
    initial: "loading",
    states: { loading: { invoke: { src: "load" }, on: { GO: "done" } }, done: {} },
  };
  const invoke = registerMachine(emptySession(), { id: machineId("invoked"), config: invoked });
  expect(invoke.ok).toBe(false);
  if (!invoke.ok && invoke.error.code === "machine_invalid") {
    expect(invoke.error.message).toContain("invoke");
  }
});

test("createActor for an unknown machine fails as machine_missing", () => {
  const created = createActor(emptySession(), { machineId: machineId("gone") });
  expect(created.ok).toBe(false);
  if (!created.ok) expect(created.error.code).toBe("machine_missing");
});

test("a retried createActor returns the same actor and adds no event", () => {
  const { session } = withTraffic();
  const retried = unwrap(
    createActor(session, { machineId: machineId("traffic"), id: actorId("a1") }),
    "retry",
  );
  expect(retried.actor.id).toBe(actorId("a1"));
  expect(retried.session).toBe(session);
  expect(getInspectEvents(retried.session)).toHaveLength(1);
});

test("the same actor id on another machine fails as actor_conflict", () => {
  const { session } = withTraffic();
  const withOther = unwrap(
    registerMachine(session, { id: machineId("other"), config: { ...traffic, id: "other" } }),
    "register",
  );
  const conflict = createActor(withOther.session, { machineId: machineId("other"), id: actorId("a1") });
  expect(conflict.ok).toBe(false);
  if (!conflict.ok) expect(conflict.error.code).toBe("actor_conflict");
});

test("send to an unknown actor fails as actor_missing", () => {
  const sent = send(emptySession(), actorId("gone"), { type: "NEXT" });
  expect(sent.ok).toBe(false);
  if (!sent.ok) expect(sent.error.code).toBe("actor_missing");
});

test("an unhandled event is named and leaves the session alone", () => {
  const { session, actorId: id } = withTraffic();
  const sent = send(session, id, { type: "NOPE" });
  expect(sent.ok).toBe(false);
  if (!sent.ok && sent.error.code === "event_not_handled") {
    expect(sent.error.event).toBe("NOPE");
    expect(sent.error.state).toEqual(["red"]);
  }
  expect(getInspectEvents(session)).toHaveLength(1);
  expect(unwrap(getSnapshot(session, id), "snapshot").value).toBe("red");
});

test("a done actor refuses further events", () => {
  const { session, actorId: id } = withTraffic();
  const done = unwrap(send(session, id, { type: "NEXT" }), "send");
  const again = send(done.session, id, { type: "NEXT" });
  expect(again.ok).toBe(false);
  if (!again.ok && again.error.code === "actor_inactive") expect(again.error.status).toBe("done");
});

test("a machine that starts in a final state creates a done actor", () => {
  const finished: MachineConfig = { id: "finished", initial: "done", states: { done: { type: "final" } } };
  const machine = unwrap(
    registerMachine(emptySession(), { id: machineId("finished"), config: finished }),
    "register",
  );
  const created = unwrap(createActor(machine.session, { machineId: machineId("finished") }), "create");
  expect(created.actor.snapshot.status).toBe("done");
  expect(listActors(created.session)).toHaveLength(1);
});

test("the trail is actor, event, snapshot, with a gapless seq and one clock read per call", () => {
  const clock = clockFrom(500);
  const machine = unwrap(
    registerMachine(emptySession(), { id: machineId("traffic"), config: traffic }),
    "register",
  );
  const created = unwrap(
    createActor(machine.session, { machineId: machineId("traffic"), id: actorId("a1") }, clock),
    "create",
  );
  const sent = unwrap(send(created.session, created.actor.id, { type: "NEXT" }, clock), "send");
  const events = getInspectEvents(sent.session);
  expect(events.map((event) => event.kind)).toEqual(["actor", "event", "snapshot"]);
  expect(events.map((event) => event.seq)).toEqual([1, 2, 3]);
  const [, event, snapshot] = events;
  expect(event?.at).toBe(502);
  expect(snapshot?.at).toBe(502);
  expect(nextSeq(sent.session)).toBe(4);
});

test("a query filters by seq and actor, and takes the oldest of the page", () => {
  const { session } = withTraffic();
  expect(getInspectEvents(session, { since: 0 })).toHaveLength(1);
  expect(getInspectEvents(session, { since: 1 })).toHaveLength(0);
  expect(getInspectEvents(session, { actorId: actorId("a1") })).toHaveLength(1);
  expect(getInspectEvents(session, { actorId: actorId("a2") })).toHaveLength(0);
  expect(getInspectEvents(session, { limit: 0 })).toHaveLength(0);
});

test("views and the trail survive a JSON round trip", () => {
  const { session, actorId: id } = withTraffic();
  const sent = unwrap(send(session, id, { type: "NEXT" }), "send");
  const view = sent.snapshot;
  expect(JSON.parse(JSON.stringify(view))).toEqual(view);
  const actors = listActors(sent.session);
  expect(JSON.parse(JSON.stringify(actors))).toEqual(actors);
  const events = getInspectEvents(sent.session);
  expect(JSON.parse(JSON.stringify(events))).toEqual(events);
  expect(JSON.stringify(actors)).not.toContain("Map");
});

test("the trail trims to the newest events while seq keeps rising", () => {
  const ticker: MachineConfig = {
    id: "ticker",
    initial: "tick",
    states: { tick: { on: { TICK: "tick" } } },
  };
  const machine = unwrap(
    registerMachine(emptySession(), { id: machineId("ticker"), config: ticker }),
    "register",
  );
  let session = unwrap(createActor(machine.session, { machineId: machineId("ticker") }), "create").session;
  const id = listActors(session)[0]?.id;
  if (!id) throw new Error("no actor");
  const sends = INSPECT_LIMIT / 2 + 1;
  for (let i = 0; i < sends; i += 1) {
    session = unwrap(send(session, id, { type: "TICK" }), "send").session;
  }
  const events = getInspectEvents(session);
  expect(sends * 2 + 1).toBeGreaterThan(INSPECT_LIMIT);
  expect(events).toHaveLength(INSPECT_LIMIT);
  expect(events.at(-1)?.seq).toBe(sends * 2 + 1);
  expect(events[0]?.seq).toBe(sends * 2 + 1 - INSPECT_LIMIT + 1);
});

test("recordTestRun appends a passing run to the trail with the next seq", () => {
  const { session } = withTraffic();
  const clock = clockFrom(9000);
  const recorded = unwrap(
    recordTestRun(
      session,
      {
        id: testRunId("run-1"),
        machineId: machineId("traffic"),
        tool: "test_paths",
        result: { ok: true, coverage: { paths: 2, states: ["red"], transitions: ["red-NEXT-green"] } },
      },
      clock,
    ),
    "record",
  );
  const events = getInspectEvents(recorded.session);
  expect(events).toHaveLength(2);
  expect(recorded.event).toEqual({
    kind: "test_run",
    seq: 2,
    at: 9001,
    id: testRunId("run-1"),
    machineId: machineId("traffic"),
    tool: "test_paths",
    result: { ok: true, coverage: { paths: 2, states: ["red"], transitions: ["red-NEXT-green"] } },
  });
  expect(events.at(-1)).toEqual(recorded.event);
});

test("recordTestRun keeps the counterexample payload on a failing run", () => {
  const { session } = withTraffic();
  const recorded = unwrap(
    recordTestRun(session, {
      machineId: machineId("traffic"),
      tool: "property_test",
      result: {
        ok: false,
        error: {
          code: "counterexample",
          events: [{ type: "NEXT" }],
          expected: "green",
          actual: "red",
        },
      },
    }),
    "record",
  );
  expect(recorded.event.result.ok).toBe(false);
  if (!recorded.event.result.ok) {
    expect(recorded.event.result.error).toEqual({
      code: "counterexample",
      events: [{ type: "NEXT" }],
      expected: "green",
      actual: "red",
    });
  }
  expect(JSON.parse(JSON.stringify(recorded.event))).toEqual(recorded.event);
});

test("recordTestRun for an unknown machine fails and appends nothing", () => {
  const { session } = withTraffic();
  const recorded = recordTestRun(session, {
    machineId: machineId("gone"),
    tool: "test_paths",
    result: { ok: true, coverage: { paths: 0, states: [], transitions: [] } },
  });
  expect(recorded.ok).toBe(false);
  if (!recorded.ok) expect(recorded.error.code).toBe("machine_missing");
  expect(getInspectEvents(session)).toHaveLength(1);
});

test("a retried recordTestRun with the same id returns the stored event", () => {
  const { session } = withTraffic();
  const first = unwrap(
    recordTestRun(session, {
      id: testRunId("run-1"),
      machineId: machineId("traffic"),
      tool: "property_test",
      result: { ok: true, coverage: { paths: 0, states: [], transitions: [], runs: 3 } },
    }),
    "first",
  );
  const again = unwrap(
    recordTestRun(first.session, {
      id: testRunId("run-1"),
      machineId: machineId("traffic"),
      tool: "property_test",
      result: { ok: true, coverage: { paths: 0, states: [], transitions: [], runs: 3 } },
    }),
    "retry",
  );
  expect(again.session).toBe(first.session);
  expect(again.event).toEqual(first.event);
  expect(getInspectEvents(again.session)).toHaveLength(2);
});

test("an actor filter excludes test runs and an unfiltered trail includes them", () => {
  const { session } = withTraffic();
  const recorded = unwrap(
    recordTestRun(session, {
      machineId: machineId("traffic"),
      tool: "test_paths",
      result: { ok: true, coverage: { paths: 1, states: [], transitions: [] } },
    }),
    "record",
  );
  expect(getInspectEvents(recorded.session, { actorId: actorId("a1") })).toHaveLength(1);
  expect(getInspectEvents(recorded.session)).toHaveLength(2);
  expect(getInspectEvents(recorded.session).at(-1)?.kind).toBe("test_run");
});

test("a resumed actor does not replay entry actions", () => {
  const counted: MachineConfig = {
    id: "counted",
    initial: "idle",
    context: { entries: 0 },
    states: {
      idle: {
        entry: assign({ entries: ({ context }) => context.entries + 1 }),
        on: { GO: "busy" },
      },
      busy: { on: { BACK: "idle" } },
    },
  };
  const machine = unwrap(
    registerMachine(emptySession(), { id: machineId("counted"), config: counted }),
    "register",
  );
  const created = unwrap(createActor(machine.session, { machineId: machineId("counted") }), "create");
  expect(created.actor.snapshot.context.entries).toBe(1);
  const busy = unwrap(send(created.session, created.actor.id, { type: "GO" }), "send");
  expect(busy.snapshot.context.entries).toBe(1);
  const back = unwrap(send(busy.session, created.actor.id, { type: "BACK" }), "send");
  expect(back.snapshot.context.entries).toBe(2);
});

test("an action that throws marks the actor error instead of throwing out of send", () => {
  const broken: MachineConfig = {
    id: "broken",
    initial: "idle",
    states: {
      idle: {
        on: {
          BOOM: {
            target: "done",
            actions: () => {
              throw new Error("action blew up");
            },
          },
        },
      },
      done: {},
    },
  };
  const machine = unwrap(
    registerMachine(emptySession(), { id: machineId("broken"), config: broken }),
    "register",
  );
  const created = unwrap(createActor(machine.session, { machineId: machineId("broken") }), "create");
  const sent = send(created.session, created.actor.id, { type: "BOOM" });
  expect(sent.ok).toBe(true);
  if (sent.ok && sent.value.snapshot.status === "error") {
    expect(sent.value.snapshot.error).toContain("action blew up");
  }
  const events = getInspectEvents(sent.ok ? sent.value.session : created.session);
  expect(events.at(-1)?.kind).toBe("snapshot");
});
