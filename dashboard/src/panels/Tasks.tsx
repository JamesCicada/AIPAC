import { useState } from 'react';
import type { Job, Task, TaskStatus } from '../../../src/hub/types.js';
import type { Act } from '../App';
import { api } from '../api';

const ORDER: TaskStatus[] = ['review', 'in_progress', 'assigned', 'open', 'blocked', 'failed', 'done', 'cancelled'];
const LABEL: Record<TaskStatus, string> = {
  review: 'In review', in_progress: 'In progress', assigned: 'Assigned', open: 'Open',
  blocked: 'Blocked', failed: 'Failed', done: 'Done', cancelled: 'Cancelled',
};
const TERMINAL = new Set<TaskStatus>(['done', 'failed', 'cancelled']);
const idNum = (id: string): number => Number(id.replace(/\D/g, '')) || 0;

function TaskCard({ t, all, job, agents, act }: { t: Task; all: Record<string, Task>; job: Job | null; agents: string[]; act: Act }) {
  const [feedback, setFeedback] = useState('');
  const waits = t.dependsOn.filter(d => all[d]?.status !== 'done');
  const effective = t.review ?? job?.review ?? false;
  return (
    <div className="task">
      <div className="head">
        <span className="mono muted">{t.id}</span> <strong>{t.title}</strong>
      </div>
      {t.description && <div className="muted small clip">{t.description}</div>}
      <div className="small">
        {t.assignee ? <>→ {t.assignee}</> : <span className="muted">unassigned</span>}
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

function NewTask({ job, agents, act }: { job: Job | null; agents: string[]; act: Act }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignee, setAssignee] = useState('');
  if (!open) return <button onClick={() => setOpen(true)}>+ task</button>;
  const submit = (): void => {
    if (!title.trim()) return;
    act(() => api.createTask({ job: job?.id, title: title.trim(), description, assignee: assignee || undefined }));
    setTitle(''); setDescription(''); setAssignee(''); setOpen(false);
  };
  return (
    <div className="newtask">
      <input placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} autoFocus />
      <textarea placeholder="Description" rows={3} value={description} onChange={e => setDescription(e.target.value)} />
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

export function Tasks({ tasks, job, agents, act }: { tasks: Record<string, Task>; job: Job | null; agents: string[]; act: Act }) {
  const mine = Object.values(tasks).filter(t => !job || t.job === job.id).sort((a, b) => idNum(a.id) - idNum(b.id));
  return (
    <div className="panel">
      <h2>Tasks <span className="count">{mine.length}</span> <span className="spacer" /><NewTask job={job} agents={agents} act={act} /></h2>
      {job && <p className="muted small goal">{job.goal}</p>}
      {mine.length === 0 && <p className="empty">No tasks in this job.</p>}
      {ORDER.map(s => {
        const group = mine.filter(t => t.status === s);
        if (group.length === 0) return null;
        return (
          <div className="group" key={s}>
            <h3 className={`status s-${s}`}><span className="dot" aria-hidden="true" />{LABEL[s]} <span className="count">{group.length}</span></h3>
            {group.map(t => <TaskCard key={t.id} t={t} all={tasks} job={job} agents={agents} act={act} />)}
          </div>
        );
      })}
    </div>
  );
}
