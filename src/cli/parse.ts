export type CliCommand =
  | { readonly name: "register"; readonly id: string; readonly config: unknown }
  | {
      readonly name: "create";
      readonly machineId: string;
      readonly id?: string;
      readonly input?: unknown;
    }
  | { readonly name: "send"; readonly actorId: string; readonly event: unknown }
  | { readonly name: "snapshot"; readonly actorId: string }
  | { readonly name: "list" }
  | {
      readonly name: "inspect";
      readonly since?: number;
      readonly limit?: number;
      readonly actorId?: string;
    }
  | {
      readonly name: "test-paths";
      readonly machineId: string;
      readonly sutModule: string;
      readonly kind?: "shortest" | "simple";
    }
  | {
      readonly name: "property-test";
      readonly machineId: string;
      readonly sutModule: string;
      readonly numberOfRuns?: number;
      readonly maxLength?: number;
      readonly seed?: number;
    }
  | { readonly name: "help" };

export type ParseFailure = {
  readonly ok: false;
  readonly error: string;
};

export type ParseSuccess = {
  readonly ok: true;
  readonly command: CliCommand;
};

export type ParseResult = ParseSuccess | ParseFailure;

export const usage = `TouchGrass CLI — drive the local session without MCP.

Usage:
  bun run cli <command> [options]

Commands:
  register       --id <id> --config <json|@file|->
  create         --machine <id> [--id <actorId>] [--input <json|@file|->]
  send           --actor <id> --event <json|@file|->
  snapshot       --actor <id>
  list
  inspect        [--since <n>] [--limit <n>] [--actor <id>]
  test-paths     --machine <id> --sut <path> [--kind shortest|simple]
  property-test  --machine <id> --sut <path> [--runs <n>] [--max-length <n>] [--seed <n>]
  help

Env:
  TOUCHGRASS_URL  session base URL (default http://127.0.0.1:8787)

JSON values accept a literal, @path to a file, or - for stdin.
SUT modules export create() → { send(event), read() }.`;

function isFlag(token: string): boolean {
  return token.startsWith("--");
}

function flagName(token: string): string {
  return token.slice(2);
}

async function readPayload(raw: string): Promise<string> {
  if (raw === "-") {
    return await Bun.stdin.text();
  }
  if (raw.startsWith("@")) {
    const path = raw.slice(1);
    if (path.length === 0) throw new Error("empty @path");
    return await Bun.file(path).text();
  }
  return raw;
}

async function parseJsonFlag(raw: string, label: string): Promise<unknown> {
  const text = (await readPayload(raw)).trim();
  if (text.length === 0) throw new Error(`${label} is empty`);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`${label} must be valid JSON`);
  }
}

function takeValue(argv: string[], index: number, flag: string): { value: string; next: number } {
  const value = argv[index + 1];
  if (value === undefined || isFlag(value)) {
    throw new Error(`${flag} needs a value`);
  }
  return { value, next: index + 2 };
}

function parseWhole(raw: string, label: string): number {
  if (!/^\d+$/.test(raw)) throw new Error(`${label} must be a whole number`);
  return Number(raw);
}

/**
 * Parse CLI argv (without the runtime binary). Async so @file / stdin payloads resolve.
 */
export async function parseArgs(argv: string[]): Promise<ParseResult> {
  try {
    if (argv.length === 0 || argv[0] === "help" || argv[0] === "--help" || argv[0] === "-h") {
      return { ok: true, command: { name: "help" } };
    }

    const [command, ...rest] = argv;
    const flags = new Map<string, string>();
    let i = 0;
    while (i < rest.length) {
      const token = rest[i]!;
      if (!isFlag(token)) {
        return { ok: false, error: `Unexpected argument ${token}` };
      }
      const name = flagName(token);
      if (name.length === 0) return { ok: false, error: "Empty flag" };
      const taken = takeValue(rest, i, `--${name}`);
      flags.set(name, taken.value);
      i = taken.next;
    }

    if (command === "register") {
      const id = flags.get("id");
      const configRaw = flags.get("config");
      if (!id || id.trim().length === 0) return { ok: false, error: "register needs --id" };
      if (!configRaw) return { ok: false, error: "register needs --config" };
      const unknown = [...flags.keys()].filter((key) => key !== "id" && key !== "config");
      if (unknown.length > 0) return { ok: false, error: `Unknown flag --${unknown[0]}` };
      const config = await parseJsonFlag(configRaw, "--config");
      if (typeof config !== "object" || config === null || Array.isArray(config)) {
        return { ok: false, error: "--config must be a JSON object" };
      }
      return { ok: true, command: { name: "register", id, config } };
    }

    if (command === "create") {
      const machineId = flags.get("machine");
      if (!machineId || machineId.trim().length === 0) {
        return { ok: false, error: "create needs --machine" };
      }
      const unknown = [...flags.keys()].filter(
        (key) => key !== "machine" && key !== "id" && key !== "input",
      );
      if (unknown.length > 0) return { ok: false, error: `Unknown flag --${unknown[0]}` };
      const id = flags.get("id");
      if (id !== undefined && id.trim().length === 0) {
        return { ok: false, error: "--id must be non-empty" };
      }
      const inputRaw = flags.get("input");
      const input = inputRaw !== undefined ? await parseJsonFlag(inputRaw, "--input") : undefined;
      return {
        ok: true,
        command: {
          name: "create",
          machineId,
          ...(id !== undefined ? { id } : {}),
          ...(input !== undefined ? { input } : {}),
        },
      };
    }

    if (command === "send") {
      const actorId = flags.get("actor");
      const eventRaw = flags.get("event");
      if (!actorId || actorId.trim().length === 0) return { ok: false, error: "send needs --actor" };
      if (!eventRaw) return { ok: false, error: "send needs --event" };
      const unknown = [...flags.keys()].filter((key) => key !== "actor" && key !== "event");
      if (unknown.length > 0) return { ok: false, error: `Unknown flag --${unknown[0]}` };
      const event = await parseJsonFlag(eventRaw, "--event");
      if (typeof event !== "object" || event === null || Array.isArray(event)) {
        return { ok: false, error: "--event must be a JSON object" };
      }
      return { ok: true, command: { name: "send", actorId, event } };
    }

    if (command === "snapshot") {
      const actorId = flags.get("actor");
      if (!actorId || actorId.trim().length === 0) {
        return { ok: false, error: "snapshot needs --actor" };
      }
      const unknown = [...flags.keys()].filter((key) => key !== "actor");
      if (unknown.length > 0) return { ok: false, error: `Unknown flag --${unknown[0]}` };
      return { ok: true, command: { name: "snapshot", actorId } };
    }

    if (command === "list") {
      if (flags.size > 0) return { ok: false, error: "list takes no flags" };
      return { ok: true, command: { name: "list" } };
    }

    if (command === "inspect") {
      const unknown = [...flags.keys()].filter(
        (key) => key !== "since" && key !== "limit" && key !== "actor",
      );
      if (unknown.length > 0) return { ok: false, error: `Unknown flag --${unknown[0]}` };
      const sinceRaw = flags.get("since");
      const limitRaw = flags.get("limit");
      const actorId = flags.get("actor");
      if (actorId !== undefined && actorId.trim().length === 0) {
        return { ok: false, error: "--actor must be non-empty" };
      }
      return {
        ok: true,
        command: {
          name: "inspect",
          ...(sinceRaw !== undefined ? { since: parseWhole(sinceRaw, "--since") } : {}),
          ...(limitRaw !== undefined ? { limit: parseWhole(limitRaw, "--limit") } : {}),
          ...(actorId !== undefined ? { actorId } : {}),
        },
      };
    }

    if (command === "test-paths") {
      const machineId = flags.get("machine");
      const sutModule = flags.get("sut");
      if (!machineId || machineId.trim().length === 0) {
        return { ok: false, error: "test-paths needs --machine" };
      }
      if (!sutModule || sutModule.trim().length === 0) {
        return { ok: false, error: "test-paths needs --sut" };
      }
      const unknown = [...flags.keys()].filter(
        (key) => key !== "machine" && key !== "sut" && key !== "kind",
      );
      if (unknown.length > 0) return { ok: false, error: `Unknown flag --${unknown[0]}` };
      const kindRaw = flags.get("kind");
      let kind: "shortest" | "simple" | undefined;
      if (kindRaw !== undefined) {
        if (kindRaw !== "shortest" && kindRaw !== "simple") {
          return { ok: false, error: "--kind must be shortest or simple" };
        }
        kind = kindRaw;
      }
      return {
        ok: true,
        command: {
          name: "test-paths",
          machineId,
          sutModule,
          ...(kind !== undefined ? { kind } : {}),
        },
      };
    }

    if (command === "property-test") {
      const machineId = flags.get("machine");
      const sutModule = flags.get("sut");
      if (!machineId || machineId.trim().length === 0) {
        return { ok: false, error: "property-test needs --machine" };
      }
      if (!sutModule || sutModule.trim().length === 0) {
        return { ok: false, error: "property-test needs --sut" };
      }
      const unknown = [...flags.keys()].filter(
        (key) =>
          key !== "machine" &&
          key !== "sut" &&
          key !== "runs" &&
          key !== "max-length" &&
          key !== "seed",
      );
      if (unknown.length > 0) return { ok: false, error: `Unknown flag --${unknown[0]}` };
      const runsRaw = flags.get("runs");
      const maxLengthRaw = flags.get("max-length");
      const seedRaw = flags.get("seed");
      return {
        ok: true,
        command: {
          name: "property-test",
          machineId,
          sutModule,
          ...(runsRaw !== undefined ? { numberOfRuns: parseWhole(runsRaw, "--runs") } : {}),
          ...(maxLengthRaw !== undefined
            ? { maxLength: parseWhole(maxLengthRaw, "--max-length") }
            : {}),
          ...(seedRaw !== undefined ? { seed: parseWhole(seedRaw, "--seed") } : {}),
        },
      };
    }

    return { ok: false, error: `Unknown command ${command}` };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
