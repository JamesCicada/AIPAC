import type { AgentStatus, AgentView, Task, TaskStatus } from '../../src/hub/types';
import { initState, type DashState } from './state';

export const isDemo = () => new URLSearchParams(location.search).get('demo') === '1';

/** Deliberately varied fixtures for visual inspection. Never persisted or sent to the server. */
export function createDemoState(): DashState {
  const now = Date.now();
  const definitions: [string, string, AgentStatus, string[]][] = [
    ['claude', 'Anthropic', 'working', ['architecture', 'review']],
    ['codex', 'OpenAI', 'working', ['backend', 'testing']],
    ['antigravity', 'Google', 'listening', ['research']],
    ['gemini', 'Google', 'quiet', ['analysis', 'documentation']],
    ['cursor', 'Anysphere', 'paused', ['frontend']],
    ['windsurf', 'Codeium', 'offline', ['refactoring']],
    ['copilot', 'GitHub', 'listening', ['implementation']],
    ['opencode', 'Open Source', 'listening', ['tooling']],
    ['custom-reviewer-with-a-long-name', 'Custom runtime', 'quiet', ['accessibility', 'long name check']],
  ];
  const agents: AgentView[] = definitions.map(([name, vendor, status, tags]) => ({
    name, vendor, status, tags, strengths: tags.join(', '), nudge: name === 'cursor',
    currentTask: name === 'claude' ? 'T2' : name === 'codex' ? 'T3' : null,
    lastSeen: now - (status === 'offline' ? 1_900_000 : status === 'quiet' ? 240_000 : 5_000),
  }));
  const examples: [TaskStatus, string, string | null][] = [
    ['review', 'Review agent identity badges', 'cursor'],
    ['in_progress', 'Implement shared dashboard components', 'claude'],
    ['in_progress', 'Validate queue delivery and persistence', 'codex'],
    ['assigned', 'Check layout at narrow widths', 'antigravity'],
    ['open', 'Document the collaboration workflow', null],
    ['blocked', 'Publish integration guide after API approval', 'gemini'],
    ['failed', 'Reconnect unavailable agent runtime', 'windsurf'],
    ['done', 'Add human controls and review settings', 'copilot'],
    ['cancelled', 'Replace the existing event bus', 'opencode'],
    ['assigned', 'Check wrapping for unusually long agent and file names', 'custom-reviewer-with-a-long-name'],
  ];
  const tasks: Task[] = examples.map(([status, title, assignee], i) => ({
    id: `T${i + 1}`, job: 'J1', title, status, assignee, createdBy: 'claude',
    description: i === 0 ? 'Inspect icon alignment, readable colors, and consistent identities across all panels.' : '',
    dependsOn: status === 'blocked' ? ['T1'] : [],
    files: i === 1 ? ['dashboard/src/AgentIdentity.tsx'] : [],
    result: status === 'review' ? 'Ready for visual review in light and dark themes.' : status === 'done' ? 'Controls are available in the dashboard.' : status === 'failed' ? 'Runtime disconnected during the request.' : null,
    feedback: status === 'blocked' ? 'Waiting for approval of the API contract.' : null,
    review: null,
  }));
  const state = initState({
    agents, tasks,
    jobs: [
      { id: 'J1', goal: 'Dashboard UI preview — all agent and task statuses', lead: 'gemini', review: true, status: 'active' },
      { id: 'J0', goal: 'Unsorted', lead: null, review: false, status: 'active' },
    ],
    locks: [
      { path: 'dashboard/src/', holder: 'claude', task: 'T2', claimedAt: now },
      { path: 'tests/hub/delivery.test.ts', holder: 'codex', task: 'T3', claimedAt: now },
      { path: 'docs/integrations/a-very-long-directory-name/configuration-reference.md', holder: 'custom-reviewer-with-a-long-name', task: 'T10', claimedAt: now },
    ],
    messages: [
      { id: 1, from: 'human', to: 'all', body: 'Use this demo to check colors, icons, spacing, and every status. These are sample records.', task: null, ts: now - 90_000 },
      ...agents.map((a, i) => ({ id: i + 2, from: a.name, to: i % 2 ? 'claude' : 'all', body: `${a.vendor} agent reporting in. Current status: ${a.status}.`, task: i === 1 ? 'T3' : null, ts: now - 80_000 + i * 6_000 })),
      { id: 20, from: 'aipac', to: 'human', body: 'Lead gemini is quiet. You can choose a different lead when working in the live dashboard.', task: null, ts: now - 5_000 },
    ],
  });
  state.feed.push(
    { kind: 'edit', path: 'dashboard/src/styles.css', ts: now - 3_000 },
    { kind: 'violation', path: 'dashboard/src/AgentIdentity.tsx', holder: 'claude', ts: now - 1_000 },
  );
  state.nudges = ['cursor'];
  return state;
}
