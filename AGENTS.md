# TouchGrass — agent notes

Local XState session for coding agents. No cloud account. Bun only.

## First run

```sh
bun install
bun run dev
```

Floor: http://127.0.0.1:8787  
Optional: `PORT`, `TOUCHGRASS_DATA` (default `.data/session.json`), `TOUCHGRASS_URL` for CLI/MCP (default `http://127.0.0.1:8787`).

## MCP

Keep `bun run dev` running. Point the client at:

```json
{
  "mcpServers": {
    "touchgrass": {
      "command": "bun",
      "args": ["run", "mcp"],
      "cwd": "/path/to/touchgrass",
      "env": { "TOUCHGRASS_URL": "http://127.0.0.1:8787" }
    }
  }
}
```

Tools: `register_machine`, `create_actor`, `send`, `get_snapshot`, `list_actors`, `get_inspect_events`, `test_paths`, `property_test`.

## CLI (same verbs)

```sh
bun run cli -- help
bun run cli -- register --id light --config '{"initial":"red","states":{"red":{"on":{"NEXT":"green"}},"green":{}}}'
bun run cli -- create --machine light --id lamp
bun run cli -- send --actor lamp --event '{"type":"NEXT"}'
bun run cli -- snapshot --actor lamp
```

## Persistence

Mutating API calls write the session to `.data/session.json`. Restart reloads it. No Convex or other backend — do not reintroduce cloud deps for the session store.

## Checks

```sh
bun test
bun run typecheck
bun run demo:persist
```
