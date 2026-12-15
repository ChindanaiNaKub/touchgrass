export type RpcId = number | string;

export type RpcMessage = {
  jsonrpc?: string;
  id?: RpcId;
  method?: string;
  params?: unknown;
};

const encoder = new TextEncoder();

// MCP stdio transport is newline-delimited JSON: one message per line.
export function encodeFrame(value: unknown): Uint8Array {
  return encoder.encode(`${JSON.stringify(value)}\n`);
}

export function takeFrames(buffer: Uint8Array): { frames: unknown[]; rest: Uint8Array } {
  const frames: unknown[] = [];
  const text = new TextDecoder().decode(buffer);
  let start = 0;
  for (;;) {
    const sep = text.indexOf("\n", start);
    if (sep === -1) break;
    const line = text.slice(start, sep).trim();
    if (line !== "") frames.push(JSON.parse(line));
    start = sep + 1;
  }
  return { frames, rest: encoder.encode(text.slice(start)) };
}
