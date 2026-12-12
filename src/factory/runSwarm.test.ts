import { expect, test } from "bun:test";
import type { Angle, Claim } from "../domain/types.ts";
import type { RunSnapshot } from "../domain/snapshot.ts";
import { liveSwarm } from "./live.ts";
import { runSwarm } from "./runSwarm.ts";

test("a thrown worker does not stop the floor, and notes stay off the board", async () => {
  const seen: RunSnapshot[] = [];
  let current = 0;
  let max = 0;
  const final = await runSwarm({
    prompt: "check the coupon",
    runId: "run-test",
    limit: 2,
    paceMs: 0,
    skipScout: false,
    scout: async () => "src/factory/cart.ts",
    work: async (angle: Angle) => {
      current += 1;
      max = Math.max(max, current);
      await Bun.sleep(15);
      current -= 1;
      if (angle === "docs") throw new Error("docs worker stopped");
      const claim: Claim = { id: angle, text: `secret ${angle}`, evidence: "notes", status: "verified" };
      return [claim];
    },
    synthesize: async () => ({
      synthesis: "Held the notes. Spot check wants Tear.",
      promoted: [{ id: "ok", text: "Empty cart is 0", evidence: "quote([], 0) = 0", status: "verified" }],
      hypotheses: [{ id: "h", text: "100% off looks wrong", evidence: "quote = 1", status: "hypothesis" }],
      needsVerification: true,
    }),
    verify: () => [
      {
        property: "coupon",
        status: "shrunk_failure",
        counterexample: "{\"percentOff\":100}",
        replay: "tpbt1_test",
        runs: 3,
        shrinkTrials: 2,
      },
    ],
    publish: (snapshot) => {
      seen.push(snapshot);
    },
  });

  expect(seen[0]?.stage).toBe("scout");
  expect(max).toBeLessThanOrEqual(2);
  expect(final.stage).toBe("done");
  expect(final.workers.find((worker) => worker.angle === "docs")?.status).toBe("rejected");
  expect(final.workers.filter((worker) => worker.status === "fulfilled")).toHaveLength(4);
  const body = JSON.stringify(final);
  expect(body).not.toContain("secret ");
  expect(body).not.toContain("unverified");
  expect(final.heldBack).toBe(4);
  expect(final.verification[0]?.status).toBe("shrunk_failure");
});

test("slow publishes still settle every worker", async () => {
  const final = await runSwarm({
    prompt: "check",
    runId: "run-slow",
    limit: 2,
    paceMs: 20,
    skipScout: false,
    scout: async () => "brief",
    work: async (angle) => {
      if (angle === "docs") throw new Error("docs worker stopped");
      await Bun.sleep(15);
      return [{ id: angle, text: "note", evidence: "e", status: "unverified" }];
    },
    synthesize: async () => ({ synthesis: "ok", promoted: [], hypotheses: [], needsVerification: false }),
    verify: () => [],
    publish: async () => {
      await Bun.sleep(25);
    },
  });
  expect(final.stage).toBe("done");
  expect(final.workers.map((worker) => worker.status).sort()).toEqual([
    "fulfilled",
    "fulfilled",
    "fulfilled",
    "fulfilled",
    "rejected",
  ]);
});

test("a publish that never returns still lets the swarm finish", async () => {
  const final = await runSwarm({
    prompt: "check",
    runId: "run-hang",
    limit: 2,
    paceMs: 0,
    skipScout: true,
    scout: async () => "brief",
    work: async (angle) => {
      if (angle === "docs") throw new Error("docs worker stopped");
      return [];
    },
    synthesize: async () => ({ synthesis: "ok", promoted: [], hypotheses: [], needsVerification: false }),
    verify: () => [],
    publish: () => new Promise(() => {}),
  });
  expect(final.stage).toBe("done");
  expect(final.workers.some((worker) => worker.status === "running")).toBe(false);
});

test("a scout failure stops before workers", async () => {
  let worked = false;
  const final = await runSwarm({
    prompt: "check",
    runId: "run-scout",
    limit: 2,
    paceMs: 0,
    skipScout: false,
    scout: async () => {
      throw new Error("no files");
    },
    work: async () => {
      worked = true;
      return [];
    },
    synthesize: async () => ({ synthesis: "", promoted: [], hypotheses: [], needsVerification: false }),
    verify: () => [],
    publish: () => {},
  });
  expect(final.stage).toBe("failed");
  expect(final.failure).toBe("no files");
  expect(worked).toBe(false);
});

test("the live coupon swarm holds notes back and Tear shrinks the bug", async () => {
  const final = await liveSwarm("Check the coupon quote in src/factory/cart.ts", () => {}, {
    runId: "live-test",
    paceMs: 0,
    limit: 2,
  });
  expect(final.stage).toBe("done");
  expect(final.heldBack).toBeGreaterThan(0);
  expect(final.promoted.length).toBeGreaterThan(0);
  expect(final.verification[0]?.status).toBe("shrunk_failure");
  expect(final.verification[0]?.counterexample).toContain("100");
  expect(JSON.stringify(final)).not.toContain("already yields 0");
  expect(final.workers.find((worker) => worker.angle === "docs")?.error).toBe("docs worker stopped");
}, 20_000);
