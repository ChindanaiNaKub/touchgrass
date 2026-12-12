import { expect, test } from "bun:test";
import { mapPool } from "./pool.ts";

test("a pool caps in-flight work and keeps a rejection", async () => {
  let current = 0;
  let max = 0;
  const results = await mapPool([1, 2, 3, 4, 5], 2, async (item) => {
    current += 1;
    max = Math.max(max, current);
    await Bun.sleep(20);
    current -= 1;
    if (item === 3) throw new Error("boom");
    return item * 10;
  });
  expect(max).toBe(2);
  expect(results.find((result) => result.status === "rejected")).toMatchObject({
    status: "rejected",
  });
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(4);
});
