import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createMachine } from "xstate";
import { machineConfig } from "./examples/toggle.ts";
import { runTestPaths } from "./paths.ts";
import { loadSutFactory } from "./sut.ts";

const goodPath = resolve(import.meta.dir, "examples/toggle.ts");
const badPath = resolve(import.meta.dir, "examples/toggle-bad.ts");

test("known-good SUT passes shortest paths with state coverage", async () => {
  const machine = createMachine(machineConfig);
  const sut = await loadSutFactory(goodPath);
  expect(sut.ok).toBe(true);
  if (!sut.ok) return;

  const result = await runTestPaths(machine, sut.create, { kind: "shortest" });
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.coverage.states).toContain('"off"');
  expect(result.coverage.states).toContain('"on"');
  expect(result.coverage.paths).toBeGreaterThan(0);
});

test("known-bad SUT fails with a minimal TOGGLE counterexample", async () => {
  const machine = createMachine(machineConfig);
  const sut = await loadSutFactory(badPath);
  expect(sut.ok).toBe(true);
  if (!sut.ok) return;

  const result = await runTestPaths(machine, sut.create);
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.error.code).toBe("counterexample");
  if (result.error.code !== "counterexample") return;
  expect(result.error.events).toEqual([{ type: "TOGGLE" }]);
  expect(result.error.expected).toBe("on");
  expect(result.error.actual).toBe("off");
});
