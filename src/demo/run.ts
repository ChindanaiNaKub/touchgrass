import { liveSwarm } from "../factory/live.ts";
import { pushConvex } from "../publish/convex.ts";

const prompt = process.argv[2] ?? "Check the coupon quote in src/factory/cart.ts";
let last = "";

const finalSnapshot = await liveSwarm(
  prompt,
  async (snapshot) => {
    if (snapshot.stage !== last) {
      console.log(snapshot.stage);
      last = snapshot.stage;
    }
    await pushConvex(snapshot);
  },
  { artifacts: true, paceMs: 0, limit: 2 },
);

console.log(finalSnapshot.synthesis);
const hit = finalSnapshot.verification[0];
if (hit) {
  console.log(`${hit.status} ${hit.counterexample}`);
  console.log(`shrink trials ${hit.shrinkTrials}`);
  console.log(`replay ${hit.replay}`);
}
if (hit?.status !== "shrunk_failure") process.exit(1);
