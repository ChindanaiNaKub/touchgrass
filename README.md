# TouchGrass

A local Stately-style session for coding agents. An agent registers an XState machine,
starts actors, sends events and reads snapshots. The session is a plain value, so HTTP,
MCP, CLI and the floor all read and write through the same domain.

This PR ships the session core. MCP tools (PR-2), the live floor (PR-3), the CLI (PR-4),
property tests (PR-5) and Convex persistence (PR-6) come later.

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

- `registerMachine` compiles a config once. `after` and `invoke` are rejected: PR-1
  actors are event-driven and keep no liveness between calls.
- `createActor` is idempotent by actor id, so a retried tool call is safe.
- `send` resumes the actor from its `SnapshotView`, applies one event, drops the ref.
  An unhandled event is `event_not_handled`, not a silent no-op.
- `getInspectEvents` pages the trail by `seq`. The last 500 events are kept.

`src/domain/actors.ts` is the only module that calls XState's `createActor`, and
`src/domain/parse.ts` is the only module that accepts `unknown`.

## Run

```sh
bun run dev      # session server on http://127.0.0.1:8787
bun test
bun run typecheck
```

The server exposes `GET /api/session` and `POST /api/register_machine`, `/api/create_actor`
and `/api/send`. `GET /` lists the routes.
