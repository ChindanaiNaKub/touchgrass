import { expect, test } from "bun:test";
import { handleMcp, type McpDeps, type ToolResult } from "./handle.ts";
import { encodeFrame, takeFrames } from "./protocol.ts";

function ok(body: unknown): ToolResult {
  return { ok: true, body };
}

function fail(body: unknown): ToolResult {
  return { ok: false, body };
}

function deps(overrides: Partial<McpDeps> = {}): McpDeps {
  return {
    registerMachine: async () => ok({ machine: { id: "traffic" } }),
    createActor: async () => ok({ actor: { id: "a1" } }),
    send: async () => ok({ snapshot: { value: "green" } }),
    getSnapshot: async () => ok({ snapshot: { value: "red" } }),
    listActors: async () => ok({ actors: [] }),
    getInspectEvents: async () => ok({ events: [] }),
    testPaths: async () => ok({ coverage: { paths: 1, states: [], transitions: [] } }),
    propertyTest: async () => ok({ coverage: { paths: 0, states: [], transitions: [], runs: 1 } }),
    ...overrides,
  };
}

test("ndjson lines parse and encode back as lines", async () => {
  const line = new TextEncoder().encode('{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n{"jsonrpc":"2.0","id":2,"me');
  const taken = takeFrames(line);
  expect(taken.ndjson).toBe(true);
  expect(taken.frames).toHaveLength(1);
  expect(taken.rest.byteLength).toBeGreaterThan(0);

  const reply = new TextDecoder().decode(encodeFrame({ jsonrpc: "2.0", id: 1, result: {} }, true));
  expect(reply.endsWith("\n")).toBe(true);
  expect(reply.startsWith("{")).toBe(true);
});

test("frames round-trip and tools/list names the session tools", async () => {
  const frame = encodeFrame({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  const taken = takeFrames(frame);
  expect(taken.frames).toHaveLength(1);
  expect(taken.rest.byteLength).toBe(0);

  const listed = await handleMcp(taken.frames[0], deps());
  const names = JSON.stringify(listed);
  for (const tool of [
    "register_machine",
    "create_actor",
    "send",
    "get_snapshot",
    "list_actors",
    "get_inspect_events",
    "test_paths",
    "property_test",
  ]) {
    expect(names).toContain(tool);
  }
  expect(names).not.toContain("drop");
  expect(names).not.toContain("start_swarm");
});

test("register_machine happy path and bad input", async () => {
  let posted: unknown = null;
  const called = await handleMcp(
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "register_machine",
        arguments: { id: "traffic", config: { initial: "red", states: { red: {} } } },
      },
    },
    deps({
      registerMachine: async (body) => {
        posted = body;
        return ok({ machine: { id: "traffic" } });
      },
    }),
  );
  expect(posted).toEqual({ id: "traffic", config: { initial: "red", states: { red: {} } } });
  expect(JSON.stringify(called)).toContain("traffic");

  const bad = await handleMcp(
    {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "register_machine", arguments: { id: "traffic" } },
    },
    deps(),
  );
  expect(JSON.stringify(bad)).toContain('"isError":true');
});

test("create_actor, send, get_snapshot, list, and inspect wire through", async () => {
  const calls: string[] = [];
  const wired = deps({
    createActor: async (body) => {
      calls.push(`create:${JSON.stringify(body)}`);
      return ok({ actor: { id: "a1", snapshot: { value: "red", status: "active" } } });
    },
    send: async (body) => {
      calls.push(`send:${JSON.stringify(body)}`);
      return ok({ snapshot: { value: "green", status: "done" } });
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

  const create = await handleMcp(
    {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "create_actor", arguments: { machineId: "traffic", id: "a1" } },
    },
    wired,
  );
  expect(JSON.stringify(create)).toContain("a1");

  const sent = await handleMcp(
    {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "send", arguments: { actorId: "a1", event: { type: "NEXT" } } },
    },
    wired,
  );
  expect(JSON.stringify(sent)).toContain("green");

  const snap = await handleMcp(
    {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "get_snapshot", arguments: { actorId: "a1" } },
    },
    wired,
  );
  expect(JSON.stringify(snap)).toContain("green");

  const listed = await handleMcp(
    { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "list_actors", arguments: {} } },
    wired,
  );
  expect(JSON.stringify(listed)).toContain("a1");

  const events = await handleMcp(
    {
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: { name: "get_inspect_events", arguments: { since: 0, limit: 10, actorId: "a1" } },
    },
    wired,
  );
  const eventBody = events as { result: { content: Array<{ text: string }> } };
  expect(eventBody.result.content[0]?.text).toContain('"seq": 2');

  expect(calls).toEqual([
    'create:{"machineId":"traffic","id":"a1"}',
    'send:{"actorId":"a1","event":{"type":"NEXT"}}',
    "snap:a1",
    "list",
    'events:{"since":0,"limit":10,"actorId":"a1"}',
  ]);
});

test("session errors surface as tool isError", async () => {
  const stuck = await handleMcp(
    {
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: { name: "send", arguments: { actorId: "missing", event: { type: "NEXT" } } },
    },
    deps({
      send: async () => fail({ error: { code: "actor_missing", actorId: "missing" } }),
    }),
  );
  expect(JSON.stringify(stuck)).toContain('"isError":true');
  expect(JSON.stringify(stuck)).toContain("actor_missing");
});

test("test_paths and property_test wire through", async () => {
  const calls: string[] = [];
  const wired = deps({
    testPaths: async (args) => {
      calls.push(`paths:${JSON.stringify(args)}`);
      return ok({ coverage: { paths: 2, states: ['"off"'], transitions: [] } });
    },
    propertyTest: async (args) => {
      calls.push(`prop:${JSON.stringify(args)}`);
      return ok({ coverage: { paths: 0, states: ['"off"'], transitions: [], runs: 10 } });
    },
  });

  const paths = await handleMcp(
    {
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: {
        name: "test_paths",
        arguments: {
          machineId: "toggle",
          sutModule: "./sut.ts",
          kind: "simple",
        },
      },
    },
    wired,
  );
  const pathBody = paths as { result: { content: Array<{ text: string }>; isError: boolean } };
  expect(pathBody.result.isError).toBe(false);
  expect(pathBody.result.content[0]?.text).toContain('"paths": 2');

  const prop = await handleMcp(
    {
      jsonrpc: "2.0",
      id: 13,
      method: "tools/call",
      params: {
        name: "property_test",
        arguments: {
          machineId: "toggle",
          sutModule: "./sut.ts",
          numberOfRuns: 10,
          maxLength: 5,
          seed: 1,
        },
      },
    },
    wired,
  );
  const propBody = prop as { result: { content: Array<{ text: string }>; isError: boolean } };
  expect(propBody.result.isError).toBe(false);
  expect(propBody.result.content[0]?.text).toContain('"runs": 10');

  expect(calls).toEqual([
    'paths:{"machineId":"toggle","sutModule":"./sut.ts","kind":"simple"}',
    'prop:{"machineId":"toggle","sutModule":"./sut.ts","numberOfRuns":10,"maxLength":5,"seed":1}',
  ]);

  const bad = await handleMcp(
    {
      jsonrpc: "2.0",
      id: 14,
      method: "tools/call",
      params: { name: "test_paths", arguments: { machineId: "toggle" } },
    },
    wired,
  );
  expect(JSON.stringify(bad)).toContain('"isError":true');
});

test("unknown tool and bad inspect args are rejected locally", async () => {
  const unknown = await handleMcp(
    {
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: { name: "drop", arguments: {} },
    },
    deps(),
  );
  expect(JSON.stringify(unknown)).toContain("Unknown tool");

  const badSince = await handleMcp(
    {
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: { name: "get_inspect_events", arguments: { since: 1.5 } },
    },
    deps(),
  );
  expect(JSON.stringify(badSince)).toContain('"isError":true');
});
