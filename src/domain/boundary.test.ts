import { expect, test } from "bun:test";
import { machineId } from "./ids.ts";
import type { MachineConfig } from "./machine.ts";
import {
  createActor,
  emptySession,
  getInspectEvents,
  listActors,
  listMachines,
  registerMachine,
  send,
} from "./session.ts";

const xstateFactoryImport = /import\s*\{[^}]*\bcreateActor\b[^}]*\}\s*from\s*["']xstate["']/;

async function sourceFiles(): Promise<string[]> {
  const files = ["index.ts"];
  for await (const file of new Bun.Glob("**/*.{ts,tsx}").scan("src")) files.push(`src/${file}`);
  return files.sort();
}

test("only actors.ts imports XState's createActor", async () => {
  const owners: string[] = [];
  for (const file of await sourceFiles()) {
    const text = await Bun.file(file).text();
    if (xstateFactoryImport.test(text)) owners.push(file);
  }
  expect(owners).toEqual(["src/domain/actors.ts"]);
});

test("every wire view survives a JSON round trip", () => {
  const traffic: MachineConfig = {
    id: "traffic",
    initial: "red",
    context: { turns: 0 },
    states: { red: { on: { NEXT: "green" } }, green: { type: "final" } },
  };
  const registered = registerMachine(emptySession(), { id: machineId("traffic"), config: traffic });
  if (!registered.ok) throw new Error("register failed");
  const created = createActor(registered.value.session, { machineId: machineId("traffic") });
  if (!created.ok) throw new Error("create failed");
  const sent = send(created.value.session, created.value.actor.id, { type: "NEXT" });
  if (!sent.ok) throw new Error("send failed");
  const wire = {
    machines: listMachines(sent.value.session),
    actors: listActors(sent.value.session),
    events: getInspectEvents(sent.value.session),
  };
  expect(JSON.parse(JSON.stringify(wire))).toEqual(wire);
});
