import type { RunSnapshot } from "../domain/snapshot.ts";
import type { RpcId, RpcMessage } from "./protocol.ts";

export type McpDeps = {
  start: (prompt: string) => Promise<RunSnapshot>;
  latest: () => RunSnapshot | null;
};

const tools = [
  {
    name: "start_swarm",
    description: "Run the TouchGrass swarm for a coding prompt. The result leaves out unverified worker notes.",
    inputSchema: {
      type: "object",
      properties: { prompt: { type: "string" } },
      required: ["prompt"],
    },
  },
  {
    name: "swarm_status",
    description: "Return the latest safe swarm snapshot from this process.",
    inputSchema: { type: "object", properties: {} },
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

export async function handleMcp(message: unknown, deps: McpDeps): Promise<Record<string, unknown> | null> {
  if (!isRecord(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") return null;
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
        serverInfo: { name: "touchgrass", version: "0.1.0" },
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
  if (params.name === "start_swarm") {
    const prompt = typeof args.prompt === "string" ? args.prompt.trim() : "";
    if (!prompt) return toolText(id, "Add a prompt.", true);
    const snapshot = await deps.start(prompt);
    return toolText(id, JSON.stringify(snapshot, null, 2));
  }
  if (params.name === "swarm_status") return toolText(id, JSON.stringify(deps.latest(), null, 2));
  return toolText(id, `Unknown tool ${String(params.name)}`, true);
}

export function isRpc(value: unknown): value is RpcMessage {
  return isRecord(value);
}
