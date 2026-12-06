import type { AgentView } from '../../../src/hub/types.js';
import type { Act } from '../App';
import { api } from '../api';

export function Agents({ agents, act }: { agents: Record<string, AgentView>; act: Act }) {
  const list = Object.values(agents).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="panel">
      <h2>Agents <span className="count">{list.length}</span></h2>
      {list.length === 0 && <p className="empty">No agents have joined yet.</p>}
      {list.map(a => (
        <div className="row agent" key={a.name}>
          <div className="grow">
            <div><strong>{a.name}</strong> <span className="muted">{a.vendor}</span></div>
            <div className={`status s-${a.status}`}><span className="dot" aria-hidden="true" />{a.status}{a.currentTask ? ` · ${a.currentTask}` : ''}</div>
            {a.tags.length > 0 && <div className="muted small">{a.tags.join(', ')}</div>}
          </div>
          <button onClick={() => act(() => api.pause(a.name, a.status !== 'paused'))}>{a.status === 'paused' ? 'Resume' : 'Pause'}</button>
          <button onClick={() => window.dispatchEvent(new CustomEvent('aipac:compose', { detail: a.name }))}>Message</button>
        </div>
      ))}
    </div>
  );
}
