# Connect a coding agent to TouchGrass with MCP

Use this guide to attach a coding agent on your own project to a local TouchGrass session.
The agent then registers machines and runs tests in that session.
You watch the result on the floor.

## Start the TouchGrass session

1. Open a terminal in your TouchGrass checkout.
2. Run `bun install` once.
3. Run `bun run dev`.
4. Keep that terminal open.
5. Open http://127.0.0.1:8787 in a browser.

Leave `bun run dev` running during all steps that follow.

## Add the TouchGrass MCP server

Replace `/absolute/path/to/touchgrass` with the absolute path of your TouchGrass checkout.
Use the same JSON in the config file for each client that you use.

```json
{
  "mcpServers": {
    "touchgrass": {
      "command": "bun",
      "args": ["run", "mcp"],
      "cwd": "/absolute/path/to/touchgrass",
      "env": { "TOUCHGRASS_URL": "http://127.0.0.1:8787" }
    }
  }
}
```

### Cursor

1. Put the JSON in `.cursor/mcp.json` in your project.
2. Or put the JSON in `~/.cursor/mcp.json` for all projects.
3. If that file already has an `mcpServers` object, merge the `touchgrass` entry into it.
4. Restart Cursor.

### Claude Desktop

1. On macOS, open `~/Library/Application Support/Claude/claude_desktop_config.json`.
2. On Windows, open `%APPDATA%\Claude\claude_desktop_config.json`.
3. Merge the JSON above into the `mcpServers` object in that file.
4. Quit Claude Desktop and open it again.

On Windows, write backslashes doubled in the JSON value for `cwd`.

## Verify the connection

1. Ask the agent to call `tools/list`.
2. Confirm that the response names all eight tools below.

- `register_machine`
- `create_actor`
- `send`
- `get_snapshot`
- `list_actors`
- `get_inspect_events`
- `test_paths`
- `property_test`

3. Ask the agent to call `register_machine` with these arguments.

```json
{
  "id": "light",
  "config": {
    "initial": "red",
    "states": {
      "red": { "on": { "NEXT": "green" } },
      "green": {}
    }
  }
}
```

4. Ask the agent to call `create_actor` with `{ "machineId": "light", "id": "lamp" }`.
5. Open http://127.0.0.1:8787.
6. Confirm that the floor shows the `light` machine graph for actor `lamp`.

Call `send` and `get_snapshot` next if you want to drive the actor.

## Change the session URL

The default session URL is `http://127.0.0.1:8787`.
Set `PORT` when you start `bun run dev` if you want another port.
Set `TOUCHGRASS_URL` in the MCP config to the same host and port.
Restart the MCP client after you change `TOUCHGRASS_URL`.
The floor and the MCP server must target the same session.

## Fix common errors

### The agent reports that the session server is not up

Start the session with `bun run dev`.
Confirm that http://127.0.0.1:8787 loads in a browser.
Confirm that `TOUCHGRASS_URL` matches the host and port of that session.
Restart the MCP client.

### The agent shows no TouchGrass tools

Confirm that `cwd` is the absolute path of the TouchGrass checkout.
Confirm that `bun` is on the `PATH` that the client uses.
Restart the client so that the client reads its config file again.

### The floor shows no machine after register_machine

The floor draws a graph only when an actor exists.
Call `create_actor` for the machine you registered, then reload the floor.
Confirm that `tools/list` returned `register_machine` and `create_actor`.
Confirm that the floor and the MCP server use the same session URL.
