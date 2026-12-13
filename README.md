# TouchGrass

A local Stately-style session for coding agents. An agent registers an XState machine,
starts actors, sends events and reads snapshots. The session is a plain value, so HTTP,
MCP, CLI and the floor all read and write through the same domain.

## Quick start

```sh
bun install
bun run dev
```

Open http://127.0.0.1:8787 for the live floor. No account, no `.env` required.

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

<!-- scripts from package.json -->

```sh
bun run dev         # floor + session on http://127.0.0.1:8787
bun run mcp         # stdio MCP client against TOUCHGRASS_URL (default 8787)
bun run cli -- help # same session verbs from the shell
bun run demo:floor       # drive a light over HTTP and check the floor projection
bun run demo:cli         # drive a light through the CLI against a running session
bun run demo:test-model  # path + property tests against the toggle SUT (no server)
bun run demo:persist     # push/pull a session to a temp file and time hydrate
bun test
bun run typecheck
```

Open http://127.0.0.1:8787 for the live floor. The page draws the active machine graph,
highlights the current state, and streams the inspect trail over `/live`.

The server also exposes `GET /api/session`, `GET /api/snapshot`, and `POST` for
`/api/register_machine`, `/api/create_actor`, `/api/send`, and `/api/record_test_run`
(the write-back MCP and CLI use after a local `test_paths` or `property_test` run).

## CLI

<!-- CLI commands from src/cli/parse.ts usage -->

Same verbs as MCP, without an MCP client. Point `TOUCHGRASS_URL` at a running
`bun run dev` session (default `http://127.0.0.1:8787`).

| Command | Does |
| --- | --- |
| `register --id <id> --config <json\|@file\|->` | compile and store a machine |
| `create --machine <id> [--id <actorId>] [--input <json>]` | start (or reuse) an actor |
| `send --actor <id> --event <json\|@file\|->` | one transition |
| `snapshot --actor <id>` | current snapshot |
| `list` | every live actor |
| `inspect [--since <n>] [--limit <n>] [--actor <id>]` | inspect trail |
| `test-paths --machine <id> --sut <path> [--kind shortest\|simple]` | model-based path coverage |
| `property-test --machine <id> --sut <path> [--runs <n>]` | fast-check property test |

```sh
bun run cli -- register --id light --config '{"initial":"red","states":{"red":{"on":{"NEXT":"green"}},"green":{}}}'
bun run cli -- create --machine light --id lamp
bun run cli -- send --actor lamp --event '{"type":"NEXT"}'
bun run cli -- snapshot --actor lamp
```

## Open-tier property / path tests

Agents compare a registered machine (the oracle) to a local SUT module that exports
`create()` returning `{ send(event), read() }`. Path tests walk `xstate/graph` shortest
or simple paths. Property tests sample random sequences with `fast-check` and shrink
failures to a minimal counterexample.

```sh
bun run cli -- register --id toggle --config '{"initial":"off","states":{"off":{"on":{"TOGGLE":"on"}},"on":{"on":{"TOGGLE":"off"}}}}'
bun run cli -- test-paths --machine toggle --sut src/test-model/examples/toggle.ts
bun run cli -- property-test --machine toggle --sut src/test-model/examples/toggle.ts --runs 50
```

On xstate 5 this uses `xstate/graph` + `fast-check` (not `@xstate/test@beta`, which needs
xstate 6). Example good/bad SUTs live under `src/test-model/examples/`.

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
| `test_paths` | `{ machineId, sutModule, kind? }` → path coverage or counterexample |
| `property_test` | `{ machineId, sutModule, numberOfRuns?, … }` → coverage or shrunk counterexample |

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

## Local persistence

<!-- persistence path from src/publish/local.ts -->

After every mutating API call, the process writes the Session to
`.data/session.json` (override with `TOUCHGRASS_DATA`). On boot it loads that
file when present. Machines, actors, and the inspect trail survive a restart.
Write failures log and leave the in-process Session running.

```sh
bun run demo:persist   # push/pull via a temp file and time a 50-event hydrate
```
