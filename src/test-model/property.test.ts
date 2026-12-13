import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createMachine } from "xstate";
import { machineConfig } from "./examples/toggle.ts";
import { runPropertyTest } from "./property.ts";
import { loadSutFactory } from "./sut.ts";

const goodPath = resolve(import.meta.dir, "examples/toggle.ts");
const badPath = resolve(import.meta.dir, "examples/toggle-bad.ts");

test("known-good SUT passes propertyTest", async () => {
  const machine = createMachine(machineConfig);
  const sut = await loadSutFactory(goodPath);
  expect(sut.ok).toBe(true);
  if (!sut.ok) return;

  const result = await runPropertyTest(machine, sut.create, {
    numberOfRuns: 50,
    maxLength: 10,
    seed: 1,
  });
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.coverage.runs).toBeGreaterThan(0);
  expect(result.coverage.states.length).toBeGreaterThan(0);
});

test("known-bad SUT fails propertyTest with a shrunk TOGGLE sequence", async () => {
  const machine = createMachine(machineConfig);
  const sut = await loadSutFactory(badPath);
  expect(sut.ok).toBe(true);
  if (!sut.ok) return;

  const result = await runPropertyTest(machine, sut.create, {
    numberOfRuns: 50,
    maxLength: 8,
    seed: 2,
  });
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.error.code).toBe("counterexample");
  if (result.error.code !== "counterexample") return;
  expect(result.error.events.length).toBeGreaterThanOrEqual(1);
  expect(result.error.events[0]).toEqual({ type: "TOGGLE" });
  expect(result.error.expected).toBe("on");
  expect(result.error.actual).toBe("off");
});

test("100 random sequences on a 5-state machine finish under 5s", async () => {
  const machine = createMachine({
    id: "five",
    initial: "s0",
    states: {
      s0: { on: { NEXT: "s1", SKIP: "s2" } },
      s1: { on: { NEXT: "s2", BACK: "s0" } },
      s2: { on: { NEXT: "s3", BACK: "s1" } },
      s3: { on: { NEXT: "s4", BACK: "s2" } },
      s4: { on: { BACK: "s3", RESET: "s0" } },
    },
  });

  let value = "s0";
  const create = () => {
    value = "s0";
    return {
      send(event: { type: string }) {
        const table: Record<string, Record<string, string>> = {
          s0: { NEXT: "s1", SKIP: "s2" },
          s1: { NEXT: "s2", BACK: "s0" },
          s2: { NEXT: "s3", BACK: "s1" },
          s3: { NEXT: "s4", BACK: "s2" },
          s4: { BACK: "s3", RESET: "s0" },
        };
        const next = table[value]?.[event.type];
        if (next) value = next;
      },
      read: () => value,
    };
  };

  const started = performance.now();
  const result = await runPropertyTest(machine, create, {
    numberOfRuns: 100,
    maxLength: 15,
    seed: 3,
  });
  const elapsed = performance.now() - started;
  expect(result.ok).toBe(true);
  expect(elapsed).toBeLessThan(5000);
});
