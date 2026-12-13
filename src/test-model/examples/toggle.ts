/**
 * Good SUT for the open-tier toggle example. Matches the machine:
 * off --TOGGLE--> on --TOGGLE--> off
 */
export function create() {
  let value: "off" | "on" = "off";
  return {
    send(event: { type: string }) {
      if (event.type === "TOGGLE") {
        value = value === "off" ? "on" : "off";
      }
    },
    read() {
      return value;
    },
  };
}

export const machineConfig = {
  id: "toggle",
  initial: "off",
  states: {
    off: { on: { TOGGLE: "on" } },
    on: { on: { TOGGLE: "off" } },
  },
} as const;
