/**
 * Live check for PR-4: drive a light over the CLI against a running session.
 *
 * Expects `bun run dev` on TOUCHGRASS_URL (default http://127.0.0.1:8787).
 */
import { $ } from "bun";

const stamp = Date.now();
const machineId = `light-${stamp}`;
const actorId = `cli-${stamp}`;
const config = JSON.stringify({
  id: "light",
  initial: "red",
  states: {
    red: { on: { NEXT: "yellow" } },
    yellow: { on: { NEXT: "green" } },
    green: { on: { NEXT: "red" } },
  },
});

async function cli(args: string[]): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const result = await $`bun src/cli/main.ts ${args}`.nothrow().quiet();
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

function mustOk(label: string, result: { exitCode: number; stdout: string; stderr: string }) {
  if (result.exitCode !== 0) {
    throw new Error(`${label} failed (${result.exitCode}): ${result.stderr || result.stdout}`);
  }
  return JSON.parse(result.stdout) as unknown;
}

mustOk("register", await cli(["register", "--id", machineId, "--config", config]));
mustOk("create", await cli(["create", "--machine", machineId, "--id", actorId]));
mustOk("send1", await cli(["send", "--actor", actorId, "--event", '{"type":"NEXT"}']));
mustOk("send2", await cli(["send", "--actor", actorId, "--event", '{"type":"NEXT"}']));
const snap = mustOk(
  "snapshot",
  await cli(["snapshot", "--actor", actorId]),
) as { snapshot: { value: unknown } };

if (snap.snapshot.value !== "green") {
  throw new Error(`expected green, got ${JSON.stringify(snap.snapshot.value)}`);
}

const listed = mustOk("list", await cli(["list"])) as { actors: Array<{ id: string }> };
if (!listed.actors.some((actor) => actor.id === actorId)) {
  throw new Error("list missing actor");
}

const events = mustOk(
  "inspect",
  await cli(["inspect", "--actor", actorId, "--since", "0", "--limit", "20"]),
) as { events: unknown[] };
if (!Array.isArray(events.events) || events.events.length === 0) {
  throw new Error("inspect returned no events");
}

console.log(`ok: cli snapshot=${String(snap.snapshot.value)} events=${events.events.length}`);
