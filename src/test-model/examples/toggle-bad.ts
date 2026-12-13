/**
 * Known-bad SUT: ignores TOGGLE. Path and property tests must fail with a
 * shrunk counterexample that expects "on" after one TOGGLE.
 */
export function create() {
  const value = "off";
  return {
    send(_event: { type: string }) {
      // intentional no-op
    },
    read() {
      return value;
    },
  };
}
