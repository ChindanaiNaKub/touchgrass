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
