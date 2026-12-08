# Setup: connecting MCP clients to prismlauncher-mcp

prismlauncher-mcp is a standard **stdio MCP server**. Any MCP client can use it; only
the registration format differs. Build once:

```sh
cd prismlauncher-mcp
npm install
npm run build
```

All examples below assume the repo lives at `C:\dev\prism\prismlauncher-mcp` and use
the portable test data dir `C:\dev\prism\test-data`. For your real Prism data,
replace `--data-dir` with `%APPDATA%\PrismLauncher` (or drop the flag and let
auto-detection find it).

## Claude Code

Add to `.mcp.json` in your project (or `~/.claude.json` for user scope):

```json
{
  "mcpServers": {
    "prism": {
      "command": "node",
      "args": ["C:\\dev\\prism\\prismlauncher-mcp\\dist\\index.js", "--data-dir", "C:\\dev\\prism\\test-data"]
    }
  }
}
```

## Codex

Add to `~/.codex/config.toml`:

```toml
[mcp_servers.prism]
command = "node"
args = ["C:\\dev\\prism\\prismlauncher-mcp\\dist\\index.js", "--data-dir", "C:\\dev\\prism\\test-data"]
```

## Generic MCP clients (Claude Desktop, Hermes, Devin, …)

Use the same shape as the Claude Code example: a stdio server entry whose
`command` is `node` and whose `args` are the built `dist/index.js` plus
`--data-dir <dir>`. Add `--read-only` for a look-but-don't-touch connection.

Environment variables, if you prefer them over args:

| Variable | Meaning |
| --- | --- |
| `PRISM_DATA_DIR` | Prism data dir (same as `--data-dir`) |
| `PRISM_EXE` | Path to `prismlauncher.exe` (launch tool) |
| `PRISM_MCP_READ_ONLY` | `1` = disable mutation tools |

## Rin (Muse) — current arrangement

Rin reaches this server over the SSH route to the PC and speaks MCP over
stdio directly; no extra registration is needed until a persistent connector
is set up. The same server binary serves every client — nothing client-specific
lives in the server.

## One data dir per server process

Each prismlauncher-mcp process is bound to exactly one data dir. To let an agent work
on both a test dir and your real data, register two server entries with
different names (e.g. `prism-test`, `prism`) — and keep the real one
`--read-only` until you trust the workflow.

## Portable installs

If `prismlauncher.exe` sits in the data dir (a portable install), the launch
tool uses that exe automatically; `PRISM_EXE` is only needed otherwise.
(This fork removed the upstream NAS-mount hook, `PRISM_NAS_BOOTSTRAP`.)
