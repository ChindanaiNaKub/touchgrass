export type RpcId = number | string;

export type RpcMessage = {
  jsonrpc?: string;
  id?: RpcId;
  method?: string;
  params?: unknown;
};

const encoder = new TextEncoder();

export function encodeFrame(value: unknown): Uint8Array {
  const body = encoder.encode(JSON.stringify(value));
  const header = encoder.encode(`Content-Length: ${body.byteLength}\r\n\r\n`);
  const frame = new Uint8Array(header.byteLength + body.byteLength);
  frame.set(header, 0);
  frame.set(body, header.byteLength);
  return frame;
}

export function takeFrames(buffer: Uint8Array): { frames: unknown[]; rest: Uint8Array } {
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
  return { frames, rest };
}

function indexOfHeaderEnd(buffer: Uint8Array): number {
  for (let i = 0; i < buffer.byteLength - 3; i += 1) {
    if (buffer[i] === 13 && buffer[i + 1] === 10 && buffer[i + 2] === 13 && buffer[i + 3] === 10) {
      return i;
    }
  }
  return -1;
}
