import { mutation, query } from "./_generated/server";
import { sessionWire } from "./schema";

export const replace = mutation({
  args: sessionWire,
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("sessions")
      .withIndex("by_key", (q) => q.eq("key", "live"))
      .unique();
    const row = { key: "live" as const, ...args, updatedAt: Date.now() };
    if (existing) await ctx.db.patch(existing._id, row);
    else await ctx.db.insert("sessions", row);
    return "live";
  },
});

export const current = query({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db
      .query("sessions")
      .withIndex("by_key", (q) => q.eq("key", "live"))
      .unique();
    if (!row) return null;
    return {
      machines: row.machines,
      actors: row.actors,
      events: row.events,
    };
  },
});
