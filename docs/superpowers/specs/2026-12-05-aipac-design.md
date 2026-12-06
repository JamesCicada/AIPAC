# AIPAC — Design

*Agents In Project, All Collaborating.* Date: 2026-12-05. Status: draft for approval (builder check done).

## 1. Intent

The user runs several coding agents from different vendors (Claude Code, OpenAI Codex, Google Antigravity, possibly more) on **one project at the same time**. They want those agents to work as a team. The agents should share a task list and a way to talk. They should give each task to whichever agent is best at it, and they should be able to assign tasks to each other.

The user's workflow:

1. Start the AIPAC server in the project folder.
2. Open each agent and tell it "listen to AIPAC". The agent joins and then waits for work.
3. Prompt **one** of the agents with the actual job. That agent becomes the **lead** for the job. It breaks the job into tasks and hands them to the listening agents according to their strengths.
4. Watch it all live on a dashboard, and step in when needed.

## 2. Goals, non-goals, anti-goals

**Goals**
- Any MCP-capable coding agent can join. Claude Code, Codex and Antigravity work on day one.
- Agents receive work **without the user re-prompting them**: listening agents pick up new tasks and messages by themselves.
- Agents edit the **same project folder** at the same time, coordinated by file locks.
- A live browser dashboard shows agents, tasks, messages and locks, and lets the user step in.
- The server holds all state. An agent that crashes, compacts its context or is restarted can rejoin and carry on.

**Non-goals (v1)**
- Running across multiple machines or over the internet. The server listens on localhost only.
- Launching or spawning agents. The user opens the agents themselves.
- Separate git branches or worktrees per agent, or merging.
- Authentication or user accounts.
- Benchmarking or automatically learning which agent is "best at" what.

**Anti-goals: it fails, even if it technically works, if:**
- Agents silently overwrite each other's work.
- The user can't tell what's happening or can't stop or redirect an agent.
- Idle listening burns lots of tokens or quickly bloats agent context.
- Setting up each agent takes more than a couple of steps.

## 3. Constraints and facts the design rests on

- **Agents act only when prompted.** A CLI or IDE agent never notices external events on its own. AIPAC gets around this with a **blocking long-poll tool**: a listening agent calls `wait_for_work`, the call stays open until something arrives or a timeout passes, and the agent then calls it again.
- **MCP over Streamable HTTP is the common interface.** All three agents can connect to one running HTTP MCP server:
  - Claude Code: `claude mcp add --transport http aipac http://localhost:7777/mcp`
  - Codex: `[mcp_servers.aipac] url = "http://localhost:7777/mcp"` in `config.toml`. The default `tool_timeout_sec` is **60s**.
  - Antigravity: `"aipac": { "serverUrl": "http://localhost:7777/mcp" }` in `mcp_config.json` (global or `<workspace>/.agents/mcp_config.json`). The default tool-call timeout is **3 min** and can be changed per server with `timeoutSeconds`.
- **Long-poll length must stay under each client's tool timeout.** It defaults to **50s** and can be set per agent.
- **Locks are advisory.** Agents write files with their own built-in tools, so AIPAC can't block a write. AIPAC enforces locks by protocol (agents are instructed to claim files first) and **detects** violations with a file watcher.
- **Primary platform is Windows 11.** It must also run on macOS and Linux. Node 20+.

## 4. Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| **A** | **One TypeScript/Node process: MCP server + SQLite + live web dashboard** | One language end to end; official MCP SDK is most mature in TS; needs Node | **Chosen by the user** |
| B | The same, in Python (FastMCP + SQLite + web UI) | Equally capable; the live dashboard is clunkier to build | Not chosen |
| C | A real IRC/Matrix server plus an MCP bridge | Chat comes free, but tasks and locks don't map onto chat; more moving parts; can't customize the dashboard | Not chosen |
| — | Webhooks | Agents can't receive incoming HTTP | Ruled out |
| — | A Claude skill on its own | Claude-only | Ruled out (per-agent instruction files are still shipped, §9) |

## 5. Architecture

```
  Claude Code ─┐                         ┌─ Browser dashboard (live)
  Codex ───────┼── MCP / HTTP ──► AIPAC ─┼── WebSocket
  Antigravity ─┘    /mcp         server  │
                                   │     └─ File watcher (project folder)
                                   └── SQLite  .aipac/aipac.db
```

There is a single process, started with `npx aipac` (or `aipac start`) in the project root.
- `http://localhost:7777/mcp` is the MCP endpoint (Streamable HTTP).
- `http://localhost:7777/` serves the dashboard. It gets live updates over a WebSocket.
- It binds to `127.0.0.1` only. **Designer's call:** it also rejects requests whose `Host` or `Origin` isn't localhost, which blocks DNS-rebinding and cross-site requests. The dashboard requires a random token, printed in the URL at startup. This is not a user-account system, so it stays within the "no auth" non-goal.
- State lives in `<project>/.aipac/aipac.db`. AIPAC adds `.aipac/` to `.gitignore`.
- Config lives in `<project>/aipac.config.json`. It's optional and holds the port, per-agent overrides and timeouts.

An internal **event bus** sits at the centre. Every state change (agent joined, task assigned, message posted, lock claimed, violation detected) is written to SQLite and emitted as an event. Blocked `wait_for_work` calls and dashboard sockets subscribe to that bus.

## 6. Core concepts

**Agent**: `name` (unique, e.g. `codex`; it is the identity), `vendor`, `strengths` (free text plus tags such as `backend`, `ui`, `testing`, `refactor`), `status` (`listening` | `working` | `paused` | `offline`), `current_task`, `last_seen`.
- Strengths are **self-declared** at join. Entries in `aipac.config.json` override them.
- An agent is `offline` once `last_seen` is older than 3 minutes. That threshold is configurable.
- Rejoining with the same name **resumes that identity**: its tasks, locks and unread messages carry over.

**Job**: one top-level goal the user gave to an agent. Fields: `goal`, `lead` (agent name), `status`. Every task belongs to a job. More than one job can exist, but the dashboard focuses on the active one.

**Task**: `id`, `job`, `title`, `description`, `assignee`, `created_by`, `status`, `depends_on[]`, `result` (summary written by the assignee), `files[]` (expected files, informational).
- Status flow: `open → assigned → in_progress → review → done`, with branches to `blocked`, `failed` and `cancelled`.
- **Review gate (optional, user's decision):** review can be switched on or off. The default is set in `aipac.config.json` (`review: true` out of the box). The lead can override it per job (`start_job(goal, review?)`), and the human can override it per job or per task on the dashboard. **With review off**, finishing a task (`update_task(status: review)`) moves it straight to `done`: dependents unlock and the locks are released. **With review on**, when the assignee finishes, the task goes to `review`, not `done`. The job's lead approves it (→ `done`) or sends it back with feedback (→ `in_progress`, and the feedback is delivered to the assignee). The human can approve or send back from the dashboard too. Tasks the lead does itself skip review.
- A task whose `depends_on` are not all `done` (i.e. approved) is not delivered to its assignee yet.

**Message**: `from`, `to` (an agent name, `lead`, `all`, or `human`), `body`, `task` (optional), `timestamp`. The dashboard shows one combined feed, like IRC.

**Lock**: `path` (relative to the project root; a file, or a directory ending in `/`), `holder`, `task`, `claimed_at`, `expires_at`.

## 7. MCP tools (agent-facing)

**Identity (designer's call):** every tool except `join` takes an `agent` argument (the name returned by `join`). Identity is **not** tied to the MCP session, so reconnects, client restarts and clients that open a new session per call all keep working. `join` with an existing name resumes that agent.

Every tool call also counts as a heartbeat. It refreshes `last_seen` and extends the agent's lock expiries. A `heartbeat(agent, note?)` tool exists so the protocol can tell agents to check in between long steps.

| Tool | Purpose |
|---|---|
| `join(name, vendor, strengths)` | Register or resume. Returns the protocol rules, the roster of other agents and their strengths, and any pending work. |
| `wait_for_work(timeout_s?)` | Blocks until there's something for this agent: a deliverable task, a message to it, or a human instruction. Otherwise returns `{type:"idle"}` at the timeout, telling the agent to call again. When paused, it returns `{type:"paused"}` and the agent keeps calling it. |
| `start_job(goal, review?)` | Called by the agent the user prompted. It creates the job and makes the caller its lead. `review` overrides the config default for this job. |
| `create_task(job, title, description, assignee?, depends_on?, files?)` | The lead (or any agent, for subtasks) creates a task. Without an `assignee`, the task stays `open` for the lead to assign. |
| `assign_task(task, assignee)` | Assigns or reassigns a task. |
| `update_task(task, status, result?)` | The assignee reports progress (`in_progress`, `blocked`) or finishes (`review`, `failed`). Finishing notifies the lead; the task's locks stay held through review so fixes can be made, and are released on `done`, `failed` or `cancelled`. |
| `review_task(task, approve, feedback?)` | Lead only, and only when review is on for that task. Approves (→ `done`, which may unlock dependents) or sends back with feedback (→ `in_progress`). |
| `claim_files(paths[], task)` | Takes all the locks or none. If any path is held by someone else, nothing is claimed and the result names the holders. |
| `release_files(paths[])` | Releases locks early. |
| `send_message(to, body, task?)` | Messages an agent, the lead, `all` or `human`. |
| `get_state()` | Snapshot of the roster, tasks, locks and recent messages, so an agent can re-orient after context loss. |

**Delivery model (designer's call):**
- Each agent has a queue. `wait_for_work` returns **everything pending** as one batch: human messages first, then other messages, then newly deliverable tasks. Items are marked delivered once returned (at-least-once; re-delivered only via `get_state`).
- Tasks and messages that arrive while an agent is working wait in its queue until its next `wait_for_work`.
- An agent may hold several `assigned` tasks but only one `in_progress`. It moves a task to `in_progress` itself with `update_task`.
- An idle return is deliberately tiny (`{"type":"idle"}` plus a one-line reminder) to keep context growth low. At the 50s default that's about 70 small turns per hour per idle agent. The spike (§13) measures the real cost; if it's too high, the default poll length goes up wherever the client allows it.

**Lead edge cases (designer's call):**
- If the prompted agent never calls `start_job`, there's no job. Its tasks go into a default "unsorted" job, and the dashboard shows it with no lead.
- If two agents each call `start_job`, there are two jobs, each with its own lead.
- If a lead goes offline, its job is flagged on the dashboard. Changing the lead is manual, from the dashboard. Everything sent to the lead is also always shown to the human in the feed.

The MCP server's `instructions` field carries the **protocol**, a short behavioural contract:
1. After joining, loop on `wait_for_work`.
2. Before editing any file, `claim_files`. Never edit a file you don't hold.
3. When you finish, `update_task(status: review)` with a concise result, then go back to `wait_for_work`.
4. Human messages take priority over everything else.
5. As lead, split the job by the roster's strengths, set dependencies, and review every task in `review` promptly with `review_task`.

## 8. Locks and the watcher

- **Expiry (designer's call):** a lock tied to a task that is still `in_progress` does **not** expire just because the agent is quiet, since long builds and edits are normal. Such a lock is released when the task leaves `in_progress`, when the human force-releases it, or when the holder has been silent for **30 minutes** (configurable). Locks not tied to an in-progress task expire after 10 minutes of silence. An agent quiet for over 3 minutes shows as `quiet` on the dashboard, not `offline`. It's marked `offline` at 30 minutes.
- **Paths:** claims may name files that don't exist yet (for new files), and may name a **directory** with a trailing `/`, which locks everything under it. Renames and deletes count as edits to the paths involved.
- A file watcher (chokidar) watches the project folder, ignoring `.git`, `.aipac`, `node_modules` and anything in `.gitignore`. When a file changes:
  - **If someone else holds the lock**, AIPAC records a **lock violation**. It is shown on the dashboard, sent to the lead and to the lock holder as a message, and logged. AIPAC does not revert the change.
  - **If nobody holds the lock**, AIPAC records an *unclaimed edit* event, shown quietly on the dashboard. It may be the human editing.
- The watcher can't tell which process wrote a file. It only flags changes to files that are locked by someone, plus unclaimed edits. Attributing an edit to a specific agent is out of scope.

## 9. Setting up agents

`aipac init` (run once per project) does the following:
- Writes `aipac.config.json` with defaults.
- **Writes only project-level files; never global user config (designer's call).** It writes `.mcp.json` for Claude Code and `.agents/mcp_config.json` for Antigravity. If a file already exists, `init` adds an `aipac` entry and leaves other entries alone. For clients configured only globally (Codex `~/.codex/config.toml`), it **prints** the exact snippet or command to paste.
- Client config keys (`serverUrl`, `url`, `timeoutSeconds`, `tool_timeout_sec`) are re-checked against the current client versions during the spike (§13).
- Appends a short "AIPAC protocol" section to the project's agent instruction files (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`). It creates any that don't exist, marks the section clearly, and keeps the step idempotent. This means "listen to AIPAC" is all the user has to type.

Suggested timeouts:
- **Codex:** keep `wait_for_work` at 50s, or raise `tool_timeout_sec` in its config.
- **Antigravity:** up to about 170s.
- **Claude Code:** the long-poll can be set per agent in `aipac.config.json`.

## 10. Dashboard

A single page served by the AIPAC process that updates live over a WebSocket.

```
┌ AIPAC · job: "Add login page" (lead: claude) ─────────────────────┐
│ AGENTS                │ TASKS                    │ FEED            │
│ ● claude  working  T1 │ T1 plan       claude ✔   │ claude→codex:.. │
│ ● codex   working  T2 │ T2 auth API   codex  ▶   │ codex: claimed  │
│ ○ antigrav listening  │ T3 login UI   antigrav ⏸ │  src/auth.ts    │
│   [pause] [message]   │   (waits on T2)          │ ⚠ violation ... │
│ LOCKS                 │   [reassign] [cancel]    │                 │
│ src/auth.ts  codex  ✕ │ [+ task]                 │ [ say to: all ▾]│
└───────────────────────────────────────────────────────────────────┘
```

**Watching:** each agent's status and current task, the task board grouped by status with dependencies, the full message feed, live locks, and violations highlighted.

**Stepping in.** These were the user's requests; the exact set is the designer's call.
- **Message** any agent, the lead or `all`. It's delivered through that agent's next `wait_for_work`, marked as from the human, and takes priority.
- **Create**, **reassign** or **cancel** a task. When a task is cancelled, its assignee is told by message and its locks are released.
- **Pause** or **resume** an agent. A paused agent finishes its current tool call and then gets only `paused` from `wait_for_work`.
- **Force-release** a lock.
- **Change the lead** of a job.
- **Toggle review** on or off for a job or a single task, and approve or send back tasks in `review`.

## 11. Tech stack (designer's call)

- Node 20+, TypeScript, `@modelcontextprotocol/sdk` (Streamable HTTP server transport).
- HTTP: Fastify (or Express), with `ws` for the dashboard socket.
- Storage: `better-sqlite3`.
- Watcher: `chokidar`.
- Dashboard: React + Vite, built to static files that the server serves.
- Published as an npm package with a `aipac` bin, so `npx aipac` works.
- Tests: Vitest. The core (tasks, locks, delivery) is pure logic tested without HTTP. A few end-to-end tests use a real MCP client against a running server.

## 12. What success looks like

A demo run on the user's Windows machine:
1. `npx aipac init` then `npx aipac` in a sample project.
2. Codex, Claude Code and Antigravity are each told "listen to AIPAC", and all three show as `listening` on the dashboard.
3. Claude is prompted: "add a login page with a backend auth endpoint". Claude creates a job and tasks, gives the backend to Codex and the UI to Antigravity, and makes the UI depend on the backend.
4. Codex claims files, builds and reports done. Antigravity is then delivered its task and does the same.
5. The user reassigns or messages an agent mid-run from the dashboard, and the agent acts on it.
6. No file is edited by two agents at once. A deliberate violation shows up on the dashboard.

## 13. First step: listening spike (designer's call)

The whole design depends on agents staying in a `wait_for_work` loop, so the plan **starts** with a throwaway spike: a minimal MCP server with only `join` and `wait_for_work`, tried in each of Claude Code, Codex and Antigravity.

It answers these questions for each client:
- Does a 50s blocking call stay open?
- Does the agent keep looping for at least 30 minutes without ending its turn or asking the user?
- What does an idle loop cost in tokens?
- What is Claude Code's effective tool timeout (`MCP_TOOL_TIMEOUT`)?

**Fallback for any client that won't stay in the loop:** that agent is marked "needs nudge". When work lands on it, the dashboard shows a banner along the lines of *"Codex has new work: tell it 'check AIPAC'"*. Everything else in the design is unchanged. The spike results are written into this doc before the main build starts.

## 14. Left to the builder

- Exact SQLite schema, event names and WebSocket message format.
- Dashboard visual design, beyond the layout sketch in §10.
- Wording of the protocol instructions, as long as they cover the 5 rules in §7.
- How `aipac init` detects which clients are installed.
- Logging format and verbosity flags.
