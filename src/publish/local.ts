import { mkdir, rename } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { Session, SessionWire } from "../domain/session.ts";
import { fromWire, toWire } from "../domain/session.ts";
import { parseSessionWire } from "../domain/parse.ts";

let tail: Promise<void> = Promise.resolve();

/** Default on-disk session path. Override with TOUCHGRASS_DATA. */
export function sessionPath(): string {
  return resolve(process.env.TOUCHGRASS_DATA ?? ".data/session.json");
}

/** Load the persisted Session, or null when missing or unreadable. */
export async function pullSession(path = sessionPath()): Promise<Session | null> {
  const file = Bun.file(path);
  if (!(await file.exists())) return null;
  try {
    const raw: unknown = await file.json();
    const parsed = parseSessionWire(raw);
    if (!parsed.ok) {
      console.error(`Session wire rejected: ${parsed.error.path} ${parsed.error.message}`);
      return null;
    }
    const session = fromWire(parsed.value);
    if (!session.ok) {
      console.error(`Session hydrate failed: ${session.error.code}`);
      return null;
    }
    return session.value;
  } catch (err) {
    console.error(`Session read failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/** Persist the live Session. Failures stay local; writes are serialized. */
export function pushSession(session: Session, path = sessionPath()): Promise<boolean> {
  const run = tail.then(() => pushOne(session, path));
  tail = run.then(
    () => {},
    () => {},
  );
  return run;
}

async function pushOne(session: Session, path: string): Promise<boolean> {
  try {
    await mkdir(dirname(path), { recursive: true });
    const wire: SessionWire = toWire(session);
    const staging = `${path}.${process.pid}.${Date.now()}.tmp`;
    await Bun.write(staging, `${JSON.stringify(wire, null, 2)}\n`);
    await rename(staging, path);
    return true;
  } catch (err) {
    console.error(`Session push failed: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}
