import type { RpcId } from "./protocol.ts";

export type ToolResult = { readonly ok: boolean; readonly body: unknown };

export type McpDeps = {
  registerMachine: (body: unknown) => Promise<ToolResult>;
  createActor: (body: unknown) => Promise<ToolResult>;
  send: (body: unknown) => Promise<ToolResult>;
  getSnapshot: (actorId: string) => Promise<ToolResult>;
  listActors: () => Promise<ToolResult>;
  getInspectEvents: (query: {
    since?: number;
    limit?: number;
    actorId?: string;
  }) => Promise<ToolResult>;
  testPaths: (args: {
    machineId: string;
    sutModule: string;
    kind?: "shortest" | "simple";
  }) => Promise<ToolResult>;
  propertyTest: (args: {
    machineId: string;
    sutModule: string;
    numberOfRuns?: number;
    maxLength?: number;
    eventTypes?: string[];
    seed?: number;
  }) => Promise<ToolResult>;
};

const tools = [
  {
    name: "register_machine",
    description: "Compile and register an XState machine config in the local TouchGrass session.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        config: { type: "object" },
      },
      required: ["id", "config"],
    },
  },
  {
    name: "create_actor",
    description: "Start an actor for a registered machine. Pass id to make retries idempotent.",
    inputSchema: {
      type: "object",
      properties: {
        machineId: { type: "string" },
        id: { type: "string" },
        input: {},
      },
      required: ["machineId"],
    },
  },
  {
    name: "send",
    description: "Send one event to an active actor and return the resulting snapshot.",
    inputSchema: {
      type: "object",
      properties: {
        actorId: { type: "string" },
        event: { type: "object" },
      },
      required: ["actorId", "event"],
    },
  },
  {
    name: "get_snapshot",
    description: "Read the current snapshot for an actor.",
    inputSchema: {
      type: "object",
      properties: { actorId: { type: "string" } },
      required: ["actorId"],
    },
  },
  {
    name: "list_actors",
    description: "List every live actor in the session.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_inspect_events",
    description: "Page the inspect trail. Pass since as the last seq you saw.",
    inputSchema: {
      type: "object",
      properties: {
        since: { type: "integer", minimum: 0 },
        limit: { type: "integer", minimum: 0 },
        actorId: { type: "string" },
      },
    },
  },
  {
    name: "test_paths",
    description:
      "Model-based path coverage: walk shortest or simple paths on a registered machine and compare a local SUT module's read() to each state.",
    inputSchema: {
      type: "object",
      properties: {
        machineId: { type: "string" },
        sutModule: {
          type: "string",
          description: "Path to a module that exports create() → { send, read }",
        },
        kind: { type: "string", enum: ["shortest", "simple"] },
      },
      required: ["machineId", "sutModule"],
    },
  },
  {
    name: "property_test",
    description:
      "Property-based test: random event sequences (fast-check) against a registered machine oracle and a local SUT. Failures shrink to a minimal counterexample.",
    inputSchema: {
      type: "object",
      properties: {
        machineId: { type: "string" },
        sutModule: {
          type: "string",
          description: "Path to a module that exports create() → { send, read }",
        },
        numberOfRuns: { type: "integer", minimum: 1 },
        maxLength: { type: "integer", minimum: 0 },
        eventTypes: { type: "array", items: { type: "string" } },
        seed: { type: "integer" },
      },
      required: ["machineId", "sutModule"],
    },
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toolText(id: RpcId, text: string, isError = false) {
  return {
    jsonrpc: "2.0",
    id,
    result: { content: [{ type: "text", text }], isError },
  };
}

function fromResult(id: RpcId, result: ToolResult) {
  return toolText(id, JSON.stringify(result.body, null, 2), !result.ok);
}

export async function handleMcp(
  message: unknown,
  deps: McpDeps,
): Promise<Record<string, unknown> | null> {
  if (!isRecord(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return null;
  }
  if (message.id === undefined) return null;
  const id = message.id as RpcId;
  const method = message.method;
  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "touchgrass", version: "0.3.0" },
      },
    };
  }
  if (method === "tools/list") return { jsonrpc: "2.0", id, result: { tools } };
  if (method === "ping") return { jsonrpc: "2.0", id, result: {} };
  if (method !== "tools/call") {
    return { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown method ${method}` } };
  }
  const params = isRecord(message.params) ? message.params : {};
  const args = isRecord(params.arguments) ? params.arguments : {};
  const name = params.name;

  if (name === "register_machine") {
    if (typeof args.id !== "string" || !isRecord(args.config)) {
      return toolText(id, "register_machine needs id (string) and config (object).", true);
    }
    return fromResult(id, await deps.registerMachine({ id: args.id, config: args.config }));
  }
  if (name === "create_actor") {
    if (typeof args.machineId !== "string") {
      return toolText(id, "create_actor needs machineId (string).", true);
    }
    const body: Record<string, unknown> = { machineId: args.machineId };
    if (args.id !== undefined) body.id = args.id;
    if (args.input !== undefined) body.input = args.input;
    return fromResult(id, await deps.createActor(body));
  }
  if (name === "send") {
    if (typeof args.actorId !== "string" || !isRecord(args.event)) {
      return toolText(id, "send needs actorId (string) and event (object).", true);
    }
    return fromResult(id, await deps.send({ actorId: args.actorId, event: args.event }));
  }
  if (name === "get_snapshot") {
    if (typeof args.actorId !== "string" || args.actorId.trim().length === 0) {
      return toolText(id, "get_snapshot needs actorId (string).", true);
    }
    return fromResult(id, await deps.getSnapshot(args.actorId));
  }
  if (name === "list_actors") {
    return fromResult(id, await deps.listActors());
  }
  if (name === "get_inspect_events") {
    const query: { since?: number; limit?: number; actorId?: string } = {};
    if (args.since !== undefined) {
      if (typeof args.since !== "number" || !Number.isInteger(args.since) || args.since < 0) {
        return toolText(id, "get_inspect_events since must be a whole number.", true);
      }
      query.since = args.since;
    }
    if (args.limit !== undefined) {
      if (typeof args.limit !== "number" || !Number.isInteger(args.limit) || args.limit < 0) {
        return toolText(id, "get_inspect_events limit must be a whole number.", true);
      }
      query.limit = args.limit;
    }
    if (args.actorId !== undefined) {
      if (typeof args.actorId !== "string" || args.actorId.trim().length === 0) {
        return toolText(id, "get_inspect_events actorId must be a non-empty string.", true);
      }
      query.actorId = args.actorId;
    }
    return fromResult(id, await deps.getInspectEvents(query));
  }
  if (name === "test_paths") {
    if (typeof args.machineId !== "string" || args.machineId.trim().length === 0) {
      return toolText(id, "test_paths needs machineId (string).", true);
    }
    if (typeof args.sutModule !== "string" || args.sutModule.trim().length === 0) {
      return toolText(id, "test_paths needs sutModule (string path).", true);
    }
    let kind: "shortest" | "simple" | undefined;
    if (args.kind !== undefined) {
      if (args.kind !== "shortest" && args.kind !== "simple") {
        return toolText(id, "test_paths kind must be shortest or simple.", true);
      }
      kind = args.kind;
    }
    return fromResult(
      id,
      await deps.testPaths({
        machineId: args.machineId,
        sutModule: args.sutModule,
        ...(kind !== undefined ? { kind } : {}),
      }),
    );
  }
  if (name === "property_test") {
    if (typeof args.machineId !== "string" || args.machineId.trim().length === 0) {
      return toolText(id, "property_test needs machineId (string).", true);
    }
    if (typeof args.sutModule !== "string" || args.sutModule.trim().length === 0) {
      return toolText(id, "property_test needs sutModule (string path).", true);
    }
    const body: {
      machineId: string;
      sutModule: string;
      numberOfRuns?: number;
      maxLength?: number;
      eventTypes?: string[];
      seed?: number;
    } = { machineId: args.machineId, sutModule: args.sutModule };
    if (args.numberOfRuns !== undefined) {
      if (
        typeof args.numberOfRuns !== "number" ||
        !Number.isInteger(args.numberOfRuns) ||
        args.numberOfRuns < 1
      ) {
        return toolText(id, "property_test numberOfRuns must be a whole number ≥ 1.", true);
      }
      body.numberOfRuns = args.numberOfRuns;
    }
    if (args.maxLength !== undefined) {
      if (
        typeof args.maxLength !== "number" ||
        !Number.isInteger(args.maxLength) ||
        args.maxLength < 0
      ) {
        return toolText(id, "property_test maxLength must be a whole number ≥ 0.", true);
      }
      body.maxLength = args.maxLength;
    }
    if (args.eventTypes !== undefined) {
      if (
        !Array.isArray(args.eventTypes) ||
        args.eventTypes.some((item) => typeof item !== "string")
      ) {
        return toolText(id, "property_test eventTypes must be an array of strings.", true);
      }
      body.eventTypes = args.eventTypes as string[];
    }
    if (args.seed !== undefined) {
      if (typeof args.seed !== "number" || !Number.isInteger(args.seed)) {
        return toolText(id, "property_test seed must be a whole number.", true);
      }
      body.seed = args.seed;
    }
    return fromResult(id, await deps.propertyTest(body));
  }
  return toolText(id, `Unknown tool ${String(name)}`, true);
}
