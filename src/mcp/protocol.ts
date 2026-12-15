export type RpcId = number | string;

export type RpcMessage = {
  jsonrpc?: string;
  id?: RpcId;
  method?: string;
  params?: unknown;
};

const encoder = new TextEncoder();

export function encodeFrame(value: unknown, ndjson = false): Uint8Array {
  const body = encoder.encode(JSON.stringify(value));
  if (ndjson) {
    const frame = new Uint8Array(body.byteLength + 1);
    frame.set(body, 0);
    frame[body.byteLength] = 10;
    return frame;
  }
  const header = encoder.encode(`Content-Length: ${body.byteLength}\r\n\r\n`);
  const frame = new Uint8Array(header.byteLength + body.byteLength);
  frame.set(header, 0);
  frame.set(body, header.byteLength);
  return frame;
}

export function takeFrames(buffer: Uint8Array): {
  frames: unknown[];
  rest: Uint8Array;
  ndjson: boolean;
} {
  if (buffer.byteLength > 0 && buffer[0] === 123) return takeLines(buffer);
  const frames: unknown[] = [];
  let rest = buffer;
  while (rest.byteLength > 0) {
    const sep = indexOfHeaderEnd(rest);
    if (sep === -1) break;
    const header = new TextDecoder().decode(rest.subarray(0, sep));
    const match = /Content-Length:\s*(\d+)/i.exec(header);
    const length = match?.[1] ? Number(match[1]) : Number.NaN;
    if (!Number.isInteger(length)) break;
    const start = sep + 4;
    if (rest.byteLength < start + length) break;
    frames.push(JSON.parse(new TextDecoder().decode(rest.subarray(start, start + length))));
    rest = rest.subarray(start + length);
  }
  return { frames, rest, ndjson: false };
}

function takeLines(buffer: Uint8Array): { frames: unknown[]; rest: Uint8Array; ndjson: boolean } {
  const last = buffer.lastIndexOf(10);
  if (last === -1) return { frames: [], rest: buffer, ndjson: true };
  const text = new TextDecoder().decode(buffer.subarray(0, last));
  const frames: unknown[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed) frames.push(JSON.parse(trimmed));
  }
  return { frames, rest: buffer.subarray(last + 1), ndjson: true };
}

function indexOfHeaderEnd(buffer: Uint8Array): number {
  for (let i = 0; i < buffer.byteLength - 3; i += 1) {
    if (buffer[i] === 13 && buffer[i + 1] === 10 && buffer[i + 2] === 13 && buffer[i + 3] === 10) {
      return i;
    }
  }
  return -1;
}
