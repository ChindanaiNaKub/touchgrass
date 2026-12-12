import { expect, test } from "bun:test";
import type { RunSnapshot } from "../domain/snapshot.ts";
import { handleMcp } from "./handle.ts";
import { encodeFrame, takeFrames } from "./protocol.ts";

const sample = {
  runId: "mcp-1",
  prompt: "check the coupon",
  stage: "done",
  brief: "src/factory/cart.ts",
  workers: [],
  synthesis: "Held the notes.",
  promoted: [{ id: "ok", text: "Empty cart is 0", evidence: "quote([], 0) = 0", status: "verified" }],
  hypotheses: [],
  verification: [],
  heldBack: 2,
  failure: "",
  trace: ["done"],
} satisfies RunSnapshot;

test("frames round-trip and unverified notes stay out of the tool result", async () => {
  const frame = encodeFrame({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  const taken = takeFrames(frame);
  expect(taken.frames).toHaveLength(1);
  expect(taken.rest.byteLength).toBe(0);

  const listed = await handleMcp(taken.frames[0], {
    start: async () => sample,
    latest: () => null,
  });
  expect(JSON.stringify(listed)).toContain("start_swarm");

  const called = await handleMcp(
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "start_swarm", arguments: { prompt: "check" } } },
    {
      start: async () => sample,
      latest: () => sample,
    },
  );
  const body = JSON.stringify(called);
  expect(body).toContain("Empty cart is 0");
  expect(body).not.toContain("unverified");
});
