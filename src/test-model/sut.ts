import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import type { SutFactory, SutDriver, TestModelError } from "./types.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asDriver(value: unknown): SutDriver | null {
  if (!isRecord(value)) return null;
  if (typeof value.send !== "function" || typeof value.read !== "function") return null;
  const send = value.send as SutDriver["send"];
  const read = value.read as SutDriver["read"];
  const dispose =
    typeof value.dispose === "function" ? (value.dispose as SutDriver["dispose"]) : undefined;
  return dispose ? { send, read, dispose } : { send, read };
}

/**
 * Load a SUT module. The module must export `create()` returning
 * `{ send(event), read() }` (optional `dispose`).
 */
export async function loadSutFactory(
  modulePath: string,
): Promise<{ ok: true; create: SutFactory } | { ok: false; error: TestModelError }> {
  if (modulePath.trim().length === 0) {
    return {
      ok: false,
      error: { code: "bad_input", path: "sutModule", message: "expected a non-empty path" },
    };
  }

  const absolute = resolve(modulePath);
  let mod: unknown;
  try {
    mod = await import(pathToFileURL(absolute).href);
  } catch (error) {
    return {
      ok: false,
      error: {
        code: "sut_invalid",
        message: `failed to load ${absolute}: ${error instanceof Error ? error.message : String(error)}`,
      },
    };
  }

  if (!isRecord(mod) || typeof mod.create !== "function") {
    return {
      ok: false,
      error: {
        code: "sut_invalid",
        message: `${absolute} must export function create()`,
      },
    };
  }

  const createExport = mod.create as () => unknown;
  return {
    ok: true,
    create: async () => {
      const driver = asDriver(await Promise.resolve(createExport()));
      if (!driver) {
        throw new Error(`${absolute} create() must return { send, read }`);
      }
      return driver;
    },
  };
}
