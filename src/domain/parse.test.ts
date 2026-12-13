import { expect, test } from "bun:test";
import { actorId, machineId } from "./ids.ts";
import {
  parseCreateActorInput,
  parseInspectQuery,
  parseRegisterMachineInput,
  parseSendInput,
} from "./parse.ts";

test("register input keeps the id and the raw config", () => {
  const parsed = parseRegisterMachineInput({ id: "traffic", config: { initial: "red" } });
  expect(parsed.ok).toBe(true);
  if (parsed.ok) {
    expect(parsed.value.id).toBe(machineId("traffic"));
    expect(parsed.value.config).toEqual({ initial: "red" });
  }
});

test("register input rejects wrong shapes and names the field", () => {
  const cases: Array<[unknown, string]> = [
    [null, ""],
    [{ config: {} }, "id"],
    [{ id: "  ", config: {} }, "id"],
    [{ id: "traffic" }, "config"],
    [{ id: "traffic", config: [] }, "config"],
    [{ id: "traffic", config: "red" }, "config"],
  ];
  for (const [value, path] of cases) {
    const parsed = parseRegisterMachineInput(value);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok && parsed.error.code === "bad_input") {
      expect(parsed.error.path).toBe(path);
      expect(parsed.error.message.length).toBeGreaterThan(0);
    }
  }
});

test("create actor input needs a machine id and brands an optional actor id", () => {
  const generated = parseCreateActorInput({ machineId: "traffic" });
  expect(generated.ok).toBe(true);
  if (generated.ok) expect(generated.value.id).toBeUndefined();

  const named = parseCreateActorInput({ machineId: "traffic", id: "a1", input: { started: true } });
  expect(named.ok).toBe(true);
  if (named.ok) {
    expect(named.value.id).toBe(actorId("a1"));
    expect(named.value.input).toEqual({ started: true });
  }

  const noMachine = parseCreateActorInput({ id: "a1" });
  expect(noMachine.ok).toBe(false);
  if (!noMachine.ok && noMachine.error.code === "bad_input") expect(noMachine.error.path).toBe("machineId");

  const badId = parseCreateActorInput({ machineId: "traffic", id: 7 });
  expect(badId.ok).toBe(false);
  if (!badId.ok && badId.error.code === "bad_input") expect(badId.error.path).toBe("id");
});

test("send input keeps the whole event payload", () => {
  const parsed = parseSendInput({ actorId: "a1", event: { type: "NEXT", turns: 2 } });
  expect(parsed.ok).toBe(true);
  if (parsed.ok) expect(parsed.value.event).toEqual({ type: "NEXT", turns: 2 });

  const noType = parseSendInput({ actorId: "a1", event: { type: "" } });
  expect(noType.ok).toBe(false);
  if (!noType.ok && noType.error.code === "bad_input") expect(noType.error.path).toBe("event.type");

  const noEvent = parseSendInput({ actorId: "a1" });
  expect(noEvent.ok).toBe(false);
  if (!noEvent.ok && noEvent.error.code === "bad_input") expect(noEvent.error.path).toBe("event");

  const noActor = parseSendInput({ event: { type: "NEXT" } });
  expect(noActor.ok).toBe(false);
  if (!noActor.ok && noActor.error.code === "bad_input") expect(noActor.error.path).toBe("actorId");
});

test("inspect query accepts empty, and rejects a non number count", () => {
  expect(parseInspectQuery(undefined)).toEqual({ ok: true, value: {} });
  expect(parseInspectQuery({ since: 0, limit: 10, actorId: "a1" }).ok).toBe(true);

  const badSince = parseInspectQuery({ since: 1.5 });
  expect(badSince.ok).toBe(false);
  if (!badSince.ok && badSince.error.code === "bad_input") expect(badSince.error.path).toBe("since");

  const badLimit = parseInspectQuery({ limit: "10" });
  expect(badLimit.ok).toBe(false);
  if (!badLimit.ok && badLimit.error.code === "bad_input") expect(badLimit.error.path).toBe("limit");

  const badActor = parseInspectQuery({ actorId: "" });
  expect(badActor.ok).toBe(false);
  if (!badActor.ok && badActor.error.code === "bad_input") expect(badActor.error.path).toBe("actorId");
});
