import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { machineConfig } from "./examples/toggle.ts";
import { runPathsAgainstSession, runPropertyAgainstSession } from "./session-run.ts";

const goodPath = resolve(import.meta.dir, "examples/toggle.ts");
const badPath = resolve(import.meta.dir, "examples/toggle-bad.ts");

test("a passing property run posts its coverage back with a run id", async () => {
  const posted: unknown[] = [];
  const result = await runPropertyAgainstSession(
    undefined,
    {
      machineId: "toggle",
      sutModule: goodPath,
      config: machineConfig,
      numberOfRuns: 10,
      seed: 42,
    },
    async (body) => {
      posted.push(body);
      return { ok: true, body: {} };
    },
  );
  expect(result.ok).toBe(true);
  expect(posted).toHaveLength(1);
  const body = posted[0] as {
    id: unknown;
    machineId: unknown;
    tool: unknown;
    result: { ok: boolean; coverage?: { runs?: number } };
  };
  expect(typeof body.id).toBe("string");
  expect(body.machineId).toBe("toggle");
  expect(body.tool).toBe("property_test");
  expect(body.result.ok).toBe(true);
  expect(body.result.coverage?.runs).toBe(10);
});

test("a failing property run posts the counterexample, not just the failure", async () => {
  const posted: unknown[] = [];
  const result = await runPropertyAgainstSession(
    undefined,
    {
      machineId: "toggle",
      sutModule: badPath,
      config: machineConfig,
      numberOfRuns: 20,
      seed: 42,
    },
    async (body) => {
      posted.push(body);
      return { ok: true, body: {} };
    },
  );
  expect(result.ok).toBe(false);
  expect(posted).toHaveLength(1);
  const body = posted[0] as {
    tool: unknown;
    result: {
      ok: boolean;
      error?: { code: string; events?: unknown[]; expected?: unknown; actual?: unknown };
    };
  };
  expect(body.tool).toBe("property_test");
  expect(body.result.ok).toBe(false);
  expect(body.result.error?.code).toBe("counterexample");
  expect(body.result.error?.events).toEqual([{ type: "TOGGLE" }]);
  expect(body.result.error?.expected).toBe("on");
  expect(body.result.error?.actual).toBe("off");
});

test("a passing path run posts with the test_paths tool name", async () => {
  const posted: unknown[] = [];
  const result = await runPathsAgainstSession(
    undefined,
    { machineId: "toggle", sutModule: goodPath, config: machineConfig, kind: "shortest" },
    async (body) => {
      posted.push(body);
      return { ok: true, body: {} };
    },
  );
  expect(result.ok).toBe(true);
  expect(posted).toHaveLength(1);
  const body = posted[0] as { tool: unknown; result: { ok: boolean } };
  expect(body.tool).toBe("test_paths");
  expect(body.result.ok).toBe(true);
});

test("a failed write-back does not change the test outcome", async () => {
  const result = await runPropertyAgainstSession(
    undefined,
    {
      machineId: "toggle",
      sutModule: goodPath,
      config: machineConfig,
      numberOfRuns: 5,
      seed: 1,
    },
    async () => {
      throw new Error("server gone");
    },
  );
  expect(result.ok).toBe(true);
});

test("no recorder means no write-back and the same outcome", async () => {
  const result = await runPathsAgainstSession(undefined, {
    machineId: "toggle",
    sutModule: goodPath,
    config: machineConfig,
  });
  expect(result.ok).toBe(true);
});

test("an unresolvable machine posts nothing", async () => {
  const posted: unknown[] = [];
  const result = await runPropertyAgainstSession(
    async () => ({ ok: true, body: { machines: [] } }),
    { machineId: "toggle", sutModule: goodPath, numberOfRuns: 5, seed: 1 },
    async (body) => {
      posted.push(body);
      return { ok: true, body: {} };
    },
  );
  expect(result.ok).toBe(false);
  expect(posted).toHaveLength(0);
});
