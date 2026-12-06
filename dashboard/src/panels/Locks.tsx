import type { Lock } from '../../../src/hub/types.js';
import type { Act } from '../App';
import { api } from '../api';
import { AgentIdentity } from '../AgentIdentity';

export function Locks({ locks, act }: { locks: Record<string, Lock>; act: Act }) {
  const list = Object.values(locks).sort((a, b) => a.path.localeCompare(b.path));
  return (
    <div className="panel">
      <h2>File locks <span className="count">{list.length}</span></h2>
      {list.length === 0 && <p className="empty">No files are locked.</p>}
      {list.map(l => (
        <div className="row" key={l.path}>
          <div className="grow">
            <div className="mono path">{l.path}</div>
            <div className="muted small"><AgentIdentity name={l.holder} />{l.task ? ` · ${l.task}` : ''}</div>
          </div>
          <button className="icon" title={`Release ${l.path}`} aria-label={`Release lock on ${l.path}`} onClick={() => act(() => api.release(l.path))}>✕</button>
        </div>
      ))}
    </div>
  );
}
