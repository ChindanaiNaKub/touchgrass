import { expect, test } from "bun:test";
import type { SessionClient, ToolResult } from "./client.ts";
import { runCommand, runParseFailure } from "./run.ts";

function ok(body: unknown): ToolResult {
  return { ok: true, body };
}

function fail(body: unknown): ToolResult {
  return { ok: false, body };
}

function client(overrides: Partial<SessionClient> = {}): SessionClient {
  return {
    registerMachine: async () => ok({ machine: { id: "traffic" } }),
    createActor: async () => ok({ actor: { id: "a1" } }),
    send: async () => ok({ snapshot: { value: "green" } }),
    getSnapshot: async () => ok({ snapshot: { value: "red" } }),
    listActors: async () => ok({ actors: [] }),
    getInspectEvents: async () => ok({ events: [] }),
    getSession: async () => ok({ machines: [], actors: [], events: [] }),
    testPaths: async () => ok({ coverage: { paths: 1, states: [], transitions: [] } }),
    propertyTest: async () =>
      ok({ coverage: { paths: 0, states: [], transitions: [], runs: 1 } }),
    ...overrides,
  };
}

test("runCommand wires each verb and prints JSON", async () => {
  const calls: string[] = [];
  const wired = client({
    registerMachine: async (body) => {
      calls.push(`register:${JSON.stringify(body)}`);
      return ok({ machine: { id: "traffic" } });
    },
    createActor: async (body) => {
      calls.push(`create:${JSON.stringify(body)}`);
      return ok({ actor: { id: "a1", snapshot: { value: "red" } } });
    },
    send: async (body) => {
      calls.push(`send:${JSON.stringify(body)}`);
      return ok({ snapshot: { value: "green", status: "active" } });
    },
    getSnapshot: async (actorId) => {
      calls.push(`snap:${actorId}`);
      return ok({ snapshot: { value: "green" } });
    },
    listActors: async () => {
      calls.push("list");
      return ok({ actors: [{ id: "a1" }] });
    },
    getInspectEvents: async (query) => {
      calls.push(`events:${JSON.stringify(query)}`);
      return ok({ events: [{ kind: "snapshot", seq: 2 }] });
    },
  });

  const registered = await runCommand(
    { name: "register", id: "traffic", config: { initial: "red", states: { red: {} } } },
    wired,
  );
  expect(registered.exitCode).toBe(0);
  expect(registered.stdout).toContain("traffic");

  const created = await runCommand(
    { name: "create", machineId: "traffic", id: "a1" },
    wired,
  );
  expect(created.exitCode).toBe(0);
  expect(created.stdout).toContain("a1");

  const sent = await runCommand(
    { name: "send", actorId: "a1", event: { type: "NEXT" } },
    wired,
  );
  expect(sent.exitCode).toBe(0);
  expect(sent.stdout).toContain("green");

  const snap = await runCommand({ name: "snapshot", actorId: "a1" }, wired);
  expect(snap.exitCode).toBe(0);
  expect(snap.stdout).toContain("green");

  const listed = await runCommand({ name: "list" }, wired);
  expect(listed.exitCode).toBe(0);
  expect(listed.stdout).toContain("a1");

  const events = await runCommand(
    { name: "inspect", since: 0, limit: 10, actorId: "a1" },
    wired,
  );
  expect(events.exitCode).toBe(0);
  expect(events.stdout).toContain('"seq": 2');

  expect(calls).toEqual([
    'register:{"id":"traffic","config":{"initial":"red","states":{"red":{}}}}',
    'create:{"machineId":"traffic","id":"a1"}',
    'send:{"actorId":"a1","event":{"type":"NEXT"}}',
    "snap:a1",
    "list",
    'events:{"since":0,"limit":10,"actorId":"a1"}',
  ]);
});

test("test-paths and property-test wire through", async () => {
  const calls: string[] = [];
  const wired = client({
    testPaths: async (args) => {
      calls.push(`paths:${JSON.stringify(args)}`);
      return ok({ coverage: { paths: 2, states: ['"off"'], transitions: [] } });
    },
    propertyTest: async (args) => {
      calls.push(`prop:${JSON.stringify(args)}`);
      return ok({ coverage: { paths: 0, states: [], transitions: [], runs: 5 } });
    },
  });

  const paths = await runCommand(
    {
      name: "test-paths",
      machineId: "toggle",
      sutModule: "./sut.ts",
      kind: "shortest",
    },
    wired,
  );
  expect(paths.exitCode).toBe(0);
  expect(paths.stdout).toContain('"paths": 2');

  const prop = await runCommand(
    {
      name: "property-test",
      machineId: "toggle",
      sutModule: "./sut.ts",
      numberOfRuns: 5,
      maxLength: 4,
      seed: 1,
    },
    wired,
  );
  expect(prop.exitCode).toBe(0);
  expect(prop.stdout).toContain('"runs": 5');

  expect(calls).toEqual([
    'paths:{"machineId":"toggle","sutModule":"./sut.ts","kind":"shortest"}',
    'prop:{"machineId":"toggle","sutModule":"./sut.ts","numberOfRuns":5,"maxLength":4,"seed":1}',
  ]);
});

test("session errors exit 1 on stderr", async () => {
  const stuck = await runCommand(
    { name: "send", actorId: "missing", event: { type: "NEXT" } },
    client({
      send: async () => fail({ error: { code: "actor_missing", actorId: "missing" } }),
    }),
  );
  expect(stuck.exitCode).toBe(1);
  expect(stuck.stdout).toBe("");
  expect(stuck.stderr).toContain("actor_missing");
});

test("help and parse failure include usage", async () => {
  const help = await runCommand({ name: "help" }, client());
  expect(help.exitCode).toBe(0);
  expect(help.stdout).toContain("bun run cli");

  const bad = runParseFailure("Unknown command drop");
  expect(bad.exitCode).toBe(1);
  expect(bad.stderr).toContain("Unknown command drop");
  expect(bad.stderr).toContain("register");
});
