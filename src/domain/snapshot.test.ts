import { expect, test } from "bun:test";
import { sendSwarm, stageOf, startSwarm } from "./machine.ts";
import { parseSnapshot, toSnapshot } from "./snapshot.ts";
import type { Claim } from "./types.ts";

const leaked: Claim = {
  id: "leak",
  text: "the bug is definitely on line 4",
  evidence: "src/factory/cart.ts:4",
  status: "unverified",
};

test("the public snapshot hides worker note text", () => {
  let snapshot = sendSwarm(startSwarm(), {
    type: "START",
    runId: "run-1",
    prompt: "check the coupon",
    skipScout: true,
    workers: [{ id: "implementation", angle: "implementation" }],
  });
  snapshot = sendSwarm(snapshot, { type: "WORKER_STARTED", id: "implementation" });
  snapshot = sendSwarm(snapshot, { type: "WORKER_FULFILLED", id: "implementation", claims: [leaked] });
  snapshot = sendSwarm(snapshot, { type: "WORKERS_SETTLED" });
  snapshot = sendSwarm(snapshot, {
    type: "SYNTH_DONE",
    synthesis: "Held the notes.",
    promoted: [{ id: "ok", text: "Empty cart is 0", evidence: "quote([], 0) = 0", status: "verified" }],
    hypotheses: [],
    needsVerification: false,
  });
  const pub = toSnapshot(stageOf(snapshot), snapshot.context, ["workers", "done"]);
  const body = JSON.stringify(pub);
  expect(body).not.toContain("definitely on line 4");
  expect(body).not.toContain("unverified");
  expect(pub.heldBack).toBe(1);
  expect(pub.promoted[0]?.text).toBe("Empty cart is 0");
  expect(parseSnapshot(pub)).toEqual(pub);
});

test("a network payload cannot smuggle an unverified claim onto the board", () => {
  const raw = {
    runId: "run-1",
    prompt: "check",
    stage: "done",
    brief: "",
    workers: [],
    synthesis: "",
    promoted: [{ id: "x", text: "secret", evidence: "file:1", status: "unverified" }],
    hypotheses: [],
    verification: [],
    heldBack: 0,
    failure: "",
    trace: [],
  };
  const parsed = parseSnapshot(raw);
  expect(parsed?.promoted).toEqual([]);
});
