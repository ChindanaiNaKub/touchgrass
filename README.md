# TouchGrass

A local Stately-style session for coding agents. An agent registers an XState machine,
starts actors, sends events and reads snapshots. The session is a plain value, so HTTP,
MCP, CLI and the floor all read and write through the same domain.

## Session API

```ts
import {
  emptySession,
  registerMachine,
  createActor,
  send,
  getSnapshot,
} from "./src/domain/index.ts";
```

Every verb takes a `Session` and returns `{ session, <the thing you asked for> }` or a
typed `SessionError` value. Nothing in the domain throws on input.

- `registerMachine` compiles a config once. `after` and `invoke` are rejected: actors are
  event-driven and keep no liveness between calls.
- `createActor` is idempotent by actor id, so a retried tool call is safe.
- `send` resumes the actor from its `SnapshotView`, applies one event, drops the ref.
  An unhandled event is `event_not_handled`, not a silent no-op.
- `getInspectEvents` pages the trail by `seq`. The last 500 events are kept.

`src/domain/actors.ts` is the only module that calls XState's `createActor`, and
`src/domain/parse.ts` is the only module that accepts `unknown`.

## Run

```sh
bun run dev         # floor + session on http://127.0.0.1:8787
bun run mcp         # stdio MCP client against TOUCHGRASS_URL (default 8787)
bun run demo:floor  # drive a light over HTTP and check the floor projection
bun test
bun run typecheck
```

Open http://127.0.0.1:8787 for the live floor. The page draws the active machine graph,
highlights the current state, and streams the inspect trail over `/live`.

The server also exposes `GET /api/session`, `GET /api/snapshot`, and `POST` for
`/api/register_machine`, `/api/create_actor`, and `/api/send`.

## Connect MCP

Point an MCP client at `bun run mcp`. Keep `bun run dev` running in another process.
Override the session URL with `TOUCHGRASS_URL` when the server is not on 8787.

Tools:

| Tool | Does |
| --- | --- |
| `register_machine` | `{ id, config }` → compile and store a machine |
| `create_actor` | `{ machineId, id?, input? }` → start (or reuse) an actor |
| `send` | `{ actorId, event }` → one transition |
| `get_snapshot` | `{ actorId }` → current snapshot |
| `list_actors` | every live actor |
| `get_inspect_events` | `{ since?, limit?, actorId? }` → inspect trail |

Example MCP config:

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

Later: CLI (PR-4), property tests (PR-5), Convex persistence (PR-6).
