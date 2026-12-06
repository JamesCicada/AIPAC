# AIPAC listening spike (throwaway)

Start: `cd spike && npm i && node server.mjs` (expect `listening on 127.0.0.1:7777`).
Self-check: `node selftest.mjs` (server running). Work files: `spike/work-<agent>.txt`.

## Client config
- Claude Code: `claude mcp add --transport http aipac http://localhost:7777/mcp`
- Codex, `~/.codex/config.toml`:
  ```toml
  [mcp_servers.aipac]
  url = "http://localhost:7777/mcp"
  ```
- Antigravity, `mcp_config.json`:
  ```json
  {"mcpServers":{"aipac":{"serverUrl":"http://localhost:7777/mcp"}}}
  ```

## Prompt for each agent
"join AIPAC as <name> and keep calling wait_for_work forever; when it returns work, do it, then go back to calling wait_for_work"

## Checklist
| Client | (a) 50s call completes, no client timeout | (b) loops 30 min unprompted (call count) | (c) acts on work file, then resumes | (d) tokens per idle loop | (e) Claude Code effective timeout (170s / MCP_TOOL_TIMEOUT) |
|---|---|---|---|---|---|
| Claude Code | | | | | |
| Codex | | | | | n/a |
| Antigravity | | | | | n/a |
