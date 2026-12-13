import { expect, test } from "bun:test";
import { parseArgs } from "./parse.ts";

test("help and empty argv", async () => {
  expect((await parseArgs([])).ok).toBe(true);
  expect((await parseArgs(["help"])).ok).toBe(true);
  expect((await parseArgs(["--help"])).ok).toBe(true);
});

test("register parses id and config object", async () => {
  const parsed = await parseArgs([
    "register",
    "--id",
    "traffic",
    "--config",
    '{"initial":"red","states":{"red":{}}}',
  ]);
  expect(parsed).toEqual({
    ok: true,
    command: {
      name: "register",
      id: "traffic",
      config: { initial: "red", states: { red: {} } },
    },
  });
});

test("register rejects missing flags and non-object config", async () => {
  expect((await parseArgs(["register", "--id", "traffic"])).ok).toBe(false);
  expect((await parseArgs(["register", "--config", "{}"])).ok).toBe(false);
  const bad = await parseArgs(["register", "--id", "t", "--config", "[1]"]);
  expect(bad.ok).toBe(false);
  if (!bad.ok) expect(bad.error).toContain("JSON object");
});

test("create, send, snapshot, list, and inspect route flags", async () => {
  const create = await parseArgs([
    "create",
    "--machine",
    "traffic",
    "--id",
    "a1",
    "--input",
    '{"seed":1}',
  ]);
  expect(create).toEqual({
    ok: true,
    command: { name: "create", machineId: "traffic", id: "a1", input: { seed: 1 } },
  });

  const send = await parseArgs([
    "send",
    "--actor",
    "a1",
    "--event",
    '{"type":"NEXT"}',
  ]);
  expect(send).toEqual({
    ok: true,
    command: { name: "send", actorId: "a1", event: { type: "NEXT" } },
  });

  const snap = await parseArgs(["snapshot", "--actor", "a1"]);
  expect(snap).toEqual({ ok: true, command: { name: "snapshot", actorId: "a1" } });

  const list = await parseArgs(["list"]);
  expect(list).toEqual({ ok: true, command: { name: "list" } });

  const inspect = await parseArgs([
    "inspect",
    "--since",
    "0",
    "--limit",
    "10",
    "--actor",
    "a1",
  ]);
  expect(inspect).toEqual({
    ok: true,
    command: { name: "inspect", since: 0, limit: 10, actorId: "a1" },
  });
});

test("test-paths and property-test parse flags", async () => {
  const paths = await parseArgs([
    "test-paths",
    "--machine",
    "toggle",
    "--sut",
    "./sut.ts",
    "--kind",
    "simple",
  ]);
  expect(paths).toEqual({
    ok: true,
    command: {
      name: "test-paths",
      machineId: "toggle",
      sutModule: "./sut.ts",
      kind: "simple",
    },
  });

  const prop = await parseArgs([
    "property-test",
    "--machine",
    "toggle",
    "--sut",
    "./sut.ts",
    "--runs",
    "25",
    "--max-length",
    "8",
    "--seed",
    "1",
  ]);
  expect(prop).toEqual({
    ok: true,
    command: {
      name: "property-test",
      machineId: "toggle",
      sutModule: "./sut.ts",
      numberOfRuns: 25,
      maxLength: 8,
      seed: 1,
    },
  });

  expect((await parseArgs(["test-paths", "--machine", "t"])).ok).toBe(false);
  expect((await parseArgs(["test-paths", "--machine", "t", "--sut", "s", "--kind", "all"])).ok).toBe(
    false,
  );
});

test("unknown command, unknown flags, and bad numbers fail", async () => {
  expect((await parseArgs(["drop"])).ok).toBe(false);
  expect((await parseArgs(["list", "--actor", "a1"])).ok).toBe(false);
  expect((await parseArgs(["inspect", "--since", "1.5"])).ok).toBe(false);
  expect((await parseArgs(["inspect", "--since", "-1"])).ok).toBe(false);
  expect((await parseArgs(["send", "--actor", "a1", "--event", "nope"])).ok).toBe(false);
});

test("register reads @file config", async () => {
  const path = `/tmp/touchgrass-cli-config-${Date.now()}.json`;
  await Bun.write(path, JSON.stringify({ initial: "green", states: { green: {} } }));
  const parsed = await parseArgs(["register", "--id", "g", "--config", `@${path}`]);
  expect(parsed).toEqual({
    ok: true,
    command: {
      name: "register",
      id: "g",
      config: { initial: "green", states: { green: {} } },
    },
  });
});
