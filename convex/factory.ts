import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { snapshotFields } from "./schema";

export const upsert = mutation({
  args: snapshotFields,
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("runs")
      .withIndex("by_runId", (q) => q.eq("runId", args.runId))
      .unique();
    if (existing && existing.trace.length > args.trace.length) return args.runId;
    const row = { ...args, updatedAt: Date.now() };
    if (existing) await ctx.db.patch(existing._id, row);
    else await ctx.db.insert("runs", row);
    return args.runId;
  },
});

export const latest = query({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db.query("runs").withIndex("by_updated").order("desc").first();
    if (!row) return null;
    return {
      runId: row.runId,
      prompt: row.prompt,
      stage: row.stage,
      brief: row.brief,
      synthesis: row.synthesis,
      heldBack: row.heldBack,
      failure: row.failure,
      trace: row.trace,
      workers: row.workers,
      promoted: row.promoted,
      hypotheses: row.hypotheses,
      verification: row.verification,
    };
  },
});

export const getByRunId = query({
  args: { runId: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("runs")
      .withIndex("by_runId", (q) => q.eq("runId", args.runId))
      .unique();
    if (!row) return null;
    return {
      runId: row.runId,
      prompt: row.prompt,
      stage: row.stage,
      brief: row.brief,
      synthesis: row.synthesis,
      heldBack: row.heldBack,
      failure: row.failure,
      trace: row.trace,
      workers: row.workers,
      promoted: row.promoted,
      hypotheses: row.hypotheses,
      verification: row.verification,
    };
  },
});
