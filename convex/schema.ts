import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const snapshotView = v.union(
  v.object({
    status: v.literal("active"),
    value: v.any(),
    active: v.array(v.string()),
    context: v.any(),
    tags: v.array(v.string()),
  }),
  v.object({
    status: v.literal("done"),
    value: v.any(),
    active: v.array(v.string()),
    context: v.any(),
    tags: v.array(v.string()),
    output: v.any(),
  }),
  v.object({
    status: v.literal("error"),
    value: v.any(),
    active: v.array(v.string()),
    context: v.any(),
    tags: v.array(v.string()),
    error: v.string(),
  }),
);

export const machineSummary = v.object({
  id: v.string(),
  config: v.any(),
});

export const liveActor = v.object({
  id: v.string(),
  machineId: v.string(),
  snapshot: snapshotView,
});

export const inspectEvent = v.union(
  v.object({
    kind: v.literal("actor"),
    seq: v.number(),
    at: v.number(),
    actorId: v.string(),
    machineId: v.string(),
    snapshot: snapshotView,
  }),
  v.object({
    kind: v.literal("event"),
    seq: v.number(),
    at: v.number(),
    actorId: v.string(),
    event: v.any(),
    source: v.union(v.string(), v.null()),
  }),
  v.object({
    kind: v.literal("snapshot"),
    seq: v.number(),
    at: v.number(),
    actorId: v.string(),
    snapshot: snapshotView,
  }),
);

export const sessionWire = {
  machines: v.array(machineSummary),
  actors: v.array(liveActor),
  events: v.array(inspectEvent),
};

export default defineSchema({
  sessions: defineTable({
    key: v.literal("live"),
    ...sessionWire,
    updatedAt: v.number(),
  }).index("by_key", ["key"]),
});
