import { useState } from 'react';
import type { Job, Task, TaskStatus } from '../../../src/hub/types.js';
import type { Act } from '../App';
import { api } from '../api';
import { AgentIdentity } from '../AgentIdentity';
import { Status } from '../ui';

const ORDER: TaskStatus[] = ['review', 'in_progress', 'assigned', 'open', 'blocked', 'failed', 'done', 'cancelled'];
const LABEL: Record<TaskStatus, string> = {
  review: 'In review', in_progress: 'In progress', assigned: 'Assigned', open: 'Open',
  blocked: 'Blocked', failed: 'Failed', done: 'Done', cancelled: 'Cancelled',
};
const TERMINAL = new Set<TaskStatus>(['done', 'failed', 'cancelled']);
const idNum = (id: string): number => Number(id.replace(/\D/g, '')) || 0;

export function TaskCard({ t, all, job, agents, act }: { t: Task; all: Record<string, Task>; job: Job | null; agents: string[]; act: Act }) {
  const [feedback, setFeedback] = useState('');
  const waits = t.dependsOn.filter(d => all[d]?.status !== 'done');
  const effective = t.review ?? job?.review ?? false;
  return (
    <div className="task">
      <div className="head">
        <span className="mono muted">{t.id}</span> <strong>{t.title}</strong>
      </div>
      <Status value={t.status} />
      {t.description && <p className="muted">{t.description}</p>}
      <div className="small">
        {t.assignee ? <AgentIdentity name={t.assignee} /> : <span className="muted">unassigned</span>}
        {waits.length > 0 && <span className="waits"> · waits on {waits.join(', ')}</span>}
        {t.files.length > 0 && <span className="muted mono"> · {t.files.join(', ')}</span>}
      </div>
      {t.feedback && <div className="small">Feedback: {t.feedback}</div>}
      {t.result && <div className="small clip">Result: {t.result}</div>}
      {t.status === 'review' && (
        <div className="actions">
          <input placeholder="Feedback (for send back)" value={feedback} onChange={e => setFeedback(e.target.value)} />
          <button className="ok" onClick={() => act(() => api.review(t.id, true))}>Approve</button>
          <button onClick={() => act(() => api.review(t.id, false, feedback || undefined))}>Send back</button>
        </div>
      )}
      {!TERMINAL.has(t.status) && (
        <div className="actions">
          <select value={t.assignee ?? ''} aria-label={`Assign ${t.id}`} onChange={e => e.target.value && act(() => api.assign(t.id, e.target.value))}>
            <option value="">{t.assignee ? t.assignee : 'assign…'}</option>
            {agents.filter(a => a !== t.assignee).map(a => <option key={a} value={a}>{a}</option>)}
          </select>
          <label className="check small"><input type="checkbox" checked={effective} onChange={e => act(() => api.taskReview(t.id, e.target.checked))} /> review</label>
          <button className="danger" onClick={() => act(() => api.cancel(t.id))}>Cancel</button>
        </div>
      )}
    </div>
  );
}

export function NewTask({ job, agents, act }: { job: Job | null; agents: string[]; act: Act }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignee, setAssignee] = useState('');
  if (!open) return <button className="primary" onClick={() => setOpen(true)}>+ New task</button>;
  const submit = (): void => {
    if (!title.trim()) return;
    act(() => api.createTask({ job: job?.id, title: title.trim(), description, assignee: assignee || undefined }));
    setTitle(''); setDescription(''); setAssignee(''); setOpen(false);
  };
  return (
    <div className="newtask" role="dialog" aria-label="Create task">
      <strong>Create task</strong>
      <input aria-label="Task title" placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} autoFocus />
      <textarea aria-label="Task description" placeholder="Description" rows={3} value={description} onChange={e => setDescription(e.target.value)} />
      <div className="actions">
        <select value={assignee} onChange={e => setAssignee(e.target.value)} aria-label="Assignee">
          <option value="">unassigned</option>
          {agents.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <button className="ok" onClick={submit} disabled={!title.trim()}>Create</button>
        <button onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

export function Tasks({ tasks, job, onSelect, selected }: { tasks: Record<string, Task>; job: Job | null; onSelect: (id: string) => void; selected?: string }) {
  const [layout, setLayout] = useState<'list' | 'board'>('list');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const mine = Object.values(tasks).filter(t => !job || t.job === job.id).sort((a, b) => idNum(a.id) - idNum(b.id));
  const visible = mine.filter(t => `${t.title} ${t.id} ${t.assignee ?? ''}`.toLowerCase().includes(query.toLowerCase()) && (filter === 'all' || t.status === filter));
  return (
    <div className="task-workspace">
      <div className="view-toolbar">
        <input type="search" aria-label="Search tasks" placeholder="Search tasks or agents…" value={query} onChange={e => setQuery(e.target.value)} />
        <select aria-label="Filter task status" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">All statuses</option>{ORDER.map(s => <option key={s} value={s}>{LABEL[s]}</option>)}</select>
        <div className="segmented" aria-label="Task layout"><button aria-pressed={layout === 'list'} onClick={() => setLayout('list')}>List</button><button aria-pressed={layout === 'board'} onClick={() => setLayout('board')}>Board</button></div>
      </div>
      {visible.length === 0 && <div className="empty-state"><h3>{mine.length ? 'No matching tasks' : 'A clear workspace'}</h3><p>{mine.length ? 'Try a different search or status.' : 'Create a task to get your agents working together.'}</p></div>}
      <div className={`task-groups ${layout}`}>
      {ORDER.map(s => {
        const group = visible.filter(t => t.status === s);
        if (group.length === 0) return null;
        return (
          <section className="group" key={s}>
            <h3><Status value={s} /> <span className="count">{group.length}</span></h3>
            {group.map(t => <button className={`task-row${selected === t.id ? ' selected' : ''}`} key={t.id} onClick={() => onSelect(t.id)} aria-pressed={selected === t.id}>
              <span className="mono muted">{t.id}</span><span className="task-title">{t.title}</span>
              <span className="task-owner">{t.assignee ? <AgentIdentity name={t.assignee} /> : <span className="muted">Unassigned</span>}</span>
              {t.dependsOn.some(d => tasks[d]?.status !== 'done') && <span className="dependency-indicator" title="Waiting on dependencies">Waiting</span>}
            </button>)}
          </section>
        );
      })}
      </div>
    </div>
  );
}
