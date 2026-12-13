import type { CliCommand } from "./parse.ts";
import { usage } from "./parse.ts";
import type { SessionClient, ToolResult } from "./client.ts";

export type RunResult = {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
};

function printJson(body: unknown): string {
  return `${JSON.stringify(body, null, 2)}\n`;
}

function fromTool(result: ToolResult): RunResult {
  if (result.ok) {
    return { exitCode: 0, stdout: printJson(result.body), stderr: "" };
  }
  return { exitCode: 1, stdout: "", stderr: printJson(result.body) };
}

/** Route one parsed command through the session client. */
export async function runCommand(
  command: CliCommand,
  client: SessionClient,
): Promise<RunResult> {
  if (command.name === "help") {
    return { exitCode: 0, stdout: `${usage}\n`, stderr: "" };
  }

  if (command.name === "register") {
    return fromTool(
      await client.registerMachine({ id: command.id, config: command.config }),
    );
  }

  if (command.name === "create") {
    const body: Record<string, unknown> = { machineId: command.machineId };
    if (command.id !== undefined) body.id = command.id;
    if (command.input !== undefined) body.input = command.input;
    return fromTool(await client.createActor(body));
  }

  if (command.name === "send") {
    return fromTool(
      await client.send({ actorId: command.actorId, event: command.event }),
    );
  }

  if (command.name === "snapshot") {
    return fromTool(await client.getSnapshot(command.actorId));
  }

  if (command.name === "list") {
    return fromTool(await client.listActors());
  }

  if (command.name === "test-paths") {
    return fromTool(
      await client.testPaths({
        machineId: command.machineId,
        sutModule: command.sutModule,
        ...(command.kind !== undefined ? { kind: command.kind } : {}),
      }),
    );
  }

  if (command.name === "property-test") {
    return fromTool(
      await client.propertyTest({
        machineId: command.machineId,
        sutModule: command.sutModule,
        ...(command.numberOfRuns !== undefined
          ? { numberOfRuns: command.numberOfRuns }
          : {}),
        ...(command.maxLength !== undefined ? { maxLength: command.maxLength } : {}),
        ...(command.seed !== undefined ? { seed: command.seed } : {}),
      }),
    );
  }

  const query: { since?: number; limit?: number; actorId?: string } = {};
  if (command.since !== undefined) query.since = command.since;
  if (command.limit !== undefined) query.limit = command.limit;
  if (command.actorId !== undefined) query.actorId = command.actorId;
  return fromTool(await client.getInspectEvents(query));
}

export function runParseFailure(error: string): RunResult {
  return {
    exitCode: 1,
    stdout: "",
    stderr: `${error}\n\n${usage}\n`,
  };
}
