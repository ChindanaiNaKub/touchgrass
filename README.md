# TouchGrass

Paste a prompt. A staged swarm runs, Tear checks the risky claim, and the floor shows only what was verified.

The coupon in `src/factory/cart.ts` is a demo specimen. A 100% discount leaves one cent so the verification terrace has a real failure to shrink.

## Run the floor

1. Run `bun run dev`.
2. Open http://127.0.0.1:8787.
3. Choose **Start the swarm**.
4. The terraces move from Scout to Tear. The checked bench shows a shrunk counterexample. The chip reads **Convex live** once the deployment catches up.

`bun run dev` starts the local Convex deployment when `.env.local` has `CONVEX_URL` and nothing is listening yet.

## Run the same swarm in a terminal

```sh
bun run demo
```

The process prints each stage, then a shrunk counterexample and a replay token. It exits with status 1 when Tear does not find the planted bug.

## MCP

```sh
bun run mcp
```

The process speaks MCP on stdin. Tools are `start_swarm` and `swarm_status`. Results leave out unverified worker notes.

## Tests

```sh
bun test
```
