import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const claim = v.object({
  id: v.string(),
  text: v.string(),
  evidence: v.string(),
  status: v.union(v.literal("verified"), v.literal("contradicted"), v.literal("hypothesis")),
});

const worker = v.object({
  id: v.string(),
  angle: v.string(),
  status: v.string(),
  heldBack: v.number(),
  error: v.string(),
});

const hit = v.object({
  property: v.string(),
  status: v.union(v.literal("pass"), v.literal("shrunk_failure")),
  counterexample: v.string(),
  replay: v.string(),
  runs: v.number(),
  shrinkTrials: v.number(),
});

export const snapshotFields = {
  runId: v.string(),
  prompt: v.string(),
  stage: v.string(),
  brief: v.string(),
  synthesis: v.string(),
  heldBack: v.number(),
  failure: v.string(),
  trace: v.array(v.string()),
  workers: v.array(worker),
  promoted: v.array(claim),
  hypotheses: v.array(claim),
  verification: v.array(hit),
};

export default defineSchema({
  runs: defineTable({
    ...snapshotFields,
    updatedAt: v.number(),
  })
    .index("by_runId", ["runId"])
    .index("by_updated", ["updatedAt"]),
});
