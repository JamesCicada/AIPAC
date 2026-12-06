import type { AgentView } from '../../../src/hub/types.js';
import { AgentIdentity } from '../AgentIdentity';
import { Status } from '../ui';

export function Agents({ agents, onSelect }: { agents: Record<string, AgentView>; onSelect: (name: string) => void }) {
  const list = Object.values(agents).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="agent-grid">
      {list.length === 0 && <p className="empty">No agents have joined yet.</p>}
      {list.map(a => (
        <button className="agent-card" key={a.name} onClick={() => onSelect(a.name)}>
          <div className="agent-heading"><AgentIdentity name={a.name} avatar /><Status value={a.status} /></div>
          <span className="muted small">{a.vendor}</span>
          <p>{a.currentTask ? `Working on ${a.currentTask}` : a.status === 'listening' ? 'Ready for the next task' : 'No active task'}</p>
          <div className="tags">{a.tags.map(t => <span key={t}>{t}</span>)}</div>
        </button>
      ))}
    </div>
  );
}
