import { useCallback, useEffect, useMemo, useState } from 'react';
import type { HubEvent } from '../../src/bus';
import { api, openSocket, token } from './api';
import { dismissNudge, initState, reduce, type DashState } from './state';
import { Agents } from './panels/Agents';
import { Locks } from './panels/Locks';
import { NewTask, TaskCard, Tasks } from './panels/Tasks';
import { Feed } from './panels/Feed';
import { AgentIdentity, AgentRoster } from './AgentIdentity';
import { createDemoState, isDemo } from './demo';
import { Icon, Status, type View } from './ui';

export type Act = (fn: () => Promise<unknown>) => void;
const NAV: { id: View; title: string; description: string }[] = [
  { id: 'overview', title: 'Overview', description: 'Your agents, working together.' },
  { id: 'tasks', title: 'Tasks', description: 'A shared plan. Clear ownership.' },
  { id: 'agents', title: 'Agents', description: 'The team behind the work.' },
  { id: 'activity', title: 'Activity', description: 'Every conversation and workspace event.' },
  { id: 'locks', title: 'File locks', description: 'Shared files. Coordinated changes.' },
];
type Selection = { kind: 'task' | 'agent'; id: string } | null;

export function App() {
  const demo = isDemo();
  const [state, setState] = useState<DashState | null>(() => demo ? createDemoState() : null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [jobSel, setJobSel] = useState<string | null>(null);
  const [view, setView] = useState<View>('overview');
  const [selection, setSelection] = useState<Selection>(null);
  const [composeTo, setComposeTo] = useState<string>();
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('aipac-theme') ?? 'dark'; } catch { return 'dark'; }
  });
  const hasToken = token() !== '';
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('aipac-theme', theme); } catch { /* Storage may be disabled. */ }
  }, [theme]);
  const refetch = useCallback(async () => {
    try { setState(initState(await api.state())); setError(null); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => {
    if (demo || !hasToken) return;
    return openSocket(e => setState(s => s ? reduce(s, e as HubEvent) : s), () => { setConnected(true); void refetch(); }, () => setConnected(false));
  }, [demo, hasToken, refetch]);
  const act: Act = useCallback(fn => {
    if (demo) return;
    fn().then(() => setError(null), (e: Error) => setError(e.message));
  }, [demo]);
  useEffect(() => {
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setSelection(null); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, []);
  const jobs = useMemo(() => {
    if (!state) return [];
    const withTasks = new Set(Object.values(state.tasks).map(t => t.job));
    return Object.values(state.jobs).filter(j => j.id !== 'J0' || withTasks.has('J0')).sort((a, b) => Number(b.id.slice(1)) - Number(a.id.slice(1)));
  }, [state]);
  if (!demo && !hasToken) return <div className="gate"><div className="brand-mark">A</div><h1>Different agents.<br />One workspace.</h1><p>Open the dashboard link printed by <code>aipac start</code> to connect to your project.</p><a className="button primary" href="?demo=1">Explore the demo <Icon name="arrow" /></a></div>;
  if (!state) return <div className="gate"><h1>Connecting to your workspace</h1><p>{error ?? 'Waiting for the coordination server…'}</p><button onClick={() => void refetch()}>Retry connection</button></div>;

  const job = jobs.find(j => j.id === jobSel) ?? jobs.find(j => j.status === 'active') ?? jobs[0] ?? null;
  const agents = Object.values(state.agents);
  const agentNames = agents.map(a => a.name).sort();
  const tasks = Object.values(state.tasks).filter(t => !job || t.job === job.id);
  const active = tasks.filter(t => t.status === 'in_progress');
  const attention = tasks.filter(t => ['review', 'blocked', 'failed'].includes(t.status));
  const done = tasks.filter(t => t.status === 'done').length;
  const working = agents.filter(a => a.status === 'working').length;
  const leadStatus = job?.lead ? state.agents[job.lead]?.status : undefined;
  const leadAway = job?.status === 'active' && (leadStatus === 'quiet' || leadStatus === 'offline');
  const page = NAV.find(n => n.id === view)!;
  const selectedTask = selection?.kind === 'task' ? state.tasks[selection.id] : undefined;
  const selectedAgent = selection?.kind === 'agent' ? state.agents[selection.id] : undefined;
  const selectTask = (id: string) => setSelection({ kind: 'task', id });
  const selectAgent = (id: string) => setSelection({ kind: 'agent', id });
  const navigate = (next: View) => { setView(next); setSelection(null); };
  const message = (name: string) => { setComposeTo(name); setSelection(null); setView('activity'); };

  return <AgentRoster.Provider value={state.agents}>
    <div className="app">
      <aside className="sidebar" aria-label="Workspace navigation">
        <a className="brand" href={demo ? '?demo=1' : location.search}><span className="brand-mark">A</span><span>AIPAC<span className="brand-caption">Agent workspace</span></span></a>
        <div className="workspace-picker"><span className="eyebrow">WORKSPACE</span><strong>Shared project <span className="local-badge">LOCAL</span></strong><span className="muted small">Different agents. One workspace.</span></div>
        <nav>{NAV.map(n => <button className={`nav-item${view === n.id ? ' active' : ''}`} key={n.id} onClick={() => navigate(n.id)} aria-current={view === n.id ? 'page' : undefined}><Icon name={n.id} /><span>{n.title}</span>{n.id === 'tasks' && <span className="nav-count">{tasks.length}</span>}{n.id === 'agents' && <span className="nav-count">{agents.length}</span>}</button>)}</nav>
        <div className="sidebar-team"><div className="eyebrow">CONNECTED AGENTS <span>{agents.length}</span></div>{agents.length === 0 ? <p className="muted small">Agents appear here after joining.</p> : agents.map(a => <button className="team-member" key={a.name} onClick={() => selectAgent(a.name)}><AgentIdentity name={a.name} /><span className={`status s-${a.status}`} title={a.status}><span className="dot" /><span className="sr-only">{a.status}</span></span></button>)}</div>
        <div className="sidebar-bottom"><span className={`connection ${demo || connected ? 'online' : ''}`}><span className="dot" />{demo ? 'Demo workspace' : connected ? 'Connected locally' : 'Reconnecting…'}</span><button className="icon-button" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button></div>
      </aside>
      <div className="workspace">
        <header className="topbar"><div className="breadcrumb">Workspace <span>/</span> <strong>{page.title}</strong></div><div className="top-actions"><span className="small muted">Job</span><select aria-label="Current job" value={job?.id ?? ''} disabled={!job} onChange={e => { setJobSel(e.target.value); setSelection(null); }}>{jobs.map(j => <option key={j.id} value={j.id}>{j.id} · {j.goal}</option>)}{!job && <option value="">No jobs yet</option>}</select><fieldset className="inline-fieldset new-task-anchor" disabled={demo}><NewTask job={job} agents={agentNames} act={act} /></fieldset></div></header>
        {demo && <div className="demo-banner"><span><span className="demo-pill">PREVIEW</span> Sample workspace · Explore every status. Write actions are disabled.</span><button onClick={() => { setState(createDemoState()); setSelection(null); }}>Reset demo</button></div>}
        <div className="workspace-body">
          <main className={`main-content view-${view}`} id="main-content">
            <div className="page-heading"><div><div className="eyebrow">{job ? `${job.id} / COLLABORATION` : 'COLLABORATION'}</div><h1>{page.title}</h1><p>{page.description}</p></div><span className="live-label"><span className={`dot ${connected || demo ? 'live' : ''}`} />{demo ? 'Sample data' : connected ? 'Live updates' : 'Reconnecting'}</span></div>
            {view === 'overview' && <>
              <section className="job-summary"><div><span className="eyebrow">CURRENT GOAL</span><h2>{job?.goal ?? 'Bring your agents together'}</h2><div className="job-meta">{job?.lead ? <><span className="muted">Led by</span><button className="text-button" onClick={() => selectAgent(job.lead!)}><AgentIdentity name={job.lead} /></button></> : <span className="muted">No lead assigned</span>}<span className="meta-divider" /><span className="muted">{job?.review ? 'Review required' : 'Review optional'}</span></div></div><div className="progress-summary"><span><strong>{done}</strong> / {tasks.length} complete</span><div className="progress-track"><span style={{ width: `${tasks.length ? done / tasks.length * 100 : 0}%` }} /></div></div></section>
              <div className="metrics">{[{ label: 'Agents working', value: working, note: `${agents.length} in your team`, icon: 'agents' as View }, { label: 'Tasks in progress', value: active.length, note: 'Moving the project forward', icon: 'tasks' as View }, { label: 'Needs attention', value: attention.length, note: 'Reviews, blockers & failures', icon: 'activity' as View }, { label: 'Files protected', value: Object.keys(state.locks).length, note: 'Active workspace claims', icon: 'locks' as View }].map(m => <button className="metric" key={m.label} onClick={() => navigate(m.icon === 'activity' ? 'tasks' : m.icon)}><div><span>{m.label}</span><Icon name={m.icon} /></div><strong>{m.value.toString().padStart(2, '0')}</strong><small>{m.note}</small></button>)}</div>
              <div className="overview-columns"><section><div className="section-heading"><h2>Needs attention <span className="count">{attention.length + (leadAway ? 1 : 0)}</span></h2><button className="text-button" onClick={() => navigate('tasks')}>View tasks <Icon name="arrow" size={14} /></button></div>
                <div className="attention-list">{leadAway && <button className="attention-row" onClick={() => selectAgent(job!.lead!)}><span className="attention-symbol">!</span><div><strong>Your lead agent is {leadStatus}</strong><span><AgentIdentity name={job!.lead!} /> may need a check-in. Manage the lead below.</span></div><Icon name="arrow" size={16} /></button>}{attention.map(t => <button className="attention-row" key={t.id} onClick={() => selectTask(t.id)}><Status value={t.status} /><div><strong>{t.title}</strong><span>{t.id} · {t.assignee ?? 'Unassigned'}</span></div><Icon name="arrow" size={16} /></button>)}{!attention.length && !leadAway && <div className="empty-state"><h3>All clear</h3><p>No reviews, blockers, or failures to resolve.</p></div>}</div>
                <div className="section-heading"><h2>In progress</h2><span className="muted small">{active.length} active tasks</span></div><div className="attention-list">{active.map(t => <button key={t.id} className="work-row" onClick={() => selectTask(t.id)}><span className="mono muted">{t.id}</span><strong>{t.title}</strong>{t.assignee && <AgentIdentity name={t.assignee} />}</button>)}{!active.length && <p className="empty">No tasks are running right now.</p>}</div>
              </section><section><div className="section-heading"><h2>The team</h2><button className="text-button" onClick={() => navigate('agents')}>View all <Icon name="arrow" size={14} /></button></div><div className="team-overview">{agents.slice(0, 5).map(a => <button className="overview-agent" key={a.name} onClick={() => selectAgent(a.name)}><AgentIdentity name={a.name} avatar /><Status value={a.status} /></button>)}{!agents.length && <p className="empty">Tell an agent “listen to AIPAC” to get started.</p>}</div>
                <div className="section-heading"><h2>Job settings</h2></div><fieldset className="job-settings" disabled={demo || !job || job.id === 'J0'}><label>Lead agent<select aria-label="Lead agent" value={job?.lead ?? ''} onChange={e => job && act(() => api.lead(job.id, e.target.value))}>{!job?.lead && <option value="" disabled>Choose a lead…</option>}{agentNames.map(n => <option key={n}>{n}</option>)}</select></label><label className="check"><input type="checkbox" checked={job?.review ?? false} onChange={e => job && act(() => api.jobReview(job.id, e.target.checked))} /> Require task review</label><p className="small muted">Completed work goes to the lead for approval when review is required.</p></fieldset>
              </section></div>
            </>}
            {view === 'tasks' && <Tasks tasks={state.tasks} job={job} onSelect={selectTask} selected={selectedTask?.id} />}
            {view === 'agents' && <Agents agents={state.agents} onSelect={selectAgent} />}
            {view === 'activity' && <Feed feed={state.feed} agents={agentNames} act={act} composeTo={composeTo} readOnly={demo} />}
            {view === 'locks' && <fieldset className="inline-fieldset" disabled={demo}><Locks locks={state.locks} act={act} /></fieldset>}
            {state.nudges.map(n => <div className="nudge" key={n} role="status"><span><AgentIdentity name={n} /> has new work. Tell it “check AIPAC”.</span><button onClick={() => setState(s => s ? dismissNudge(s, n) : s)}>Dismiss</button></div>)}
          </main>
          {(selectedTask || selectedAgent) && <aside className="inspector" aria-label={selectedTask ? 'Task details' : 'Agent details'}><header><span className="eyebrow">{selectedTask ? `TASK / ${selectedTask.id}` : 'AGENT DETAILS'}</span><button className="icon-button" aria-label="Close details" onClick={() => setSelection(null)}><Icon name="close" /></button></header>
            <div className="inspector-body">{selectedTask && <fieldset className="inline-fieldset" disabled={demo}><TaskCard key={selectedTask.id} t={selectedTask} all={state.tasks} job={state.jobs[selectedTask.job] ?? null} agents={agentNames} act={act} /></fieldset>}
              {selectedAgent && <><AgentIdentity name={selectedAgent.name} avatar /><p className="muted">{selectedAgent.vendor}</p><Status value={selectedAgent.status} /><div className="detail-section"><span className="eyebrow">CAPABILITIES</span><p>{selectedAgent.strengths || 'No strengths provided.'}</p><div className="tags">{selectedAgent.tags.map(t => <span key={t}>{t}</span>)}</div></div><div className="detail-section"><span className="eyebrow">CURRENT TASK</span>{selectedAgent.currentTask ? <button className="text-button" onClick={() => selectTask(selectedAgent.currentTask!)}>{selectedAgent.currentTask} <Icon name="arrow" size={14} /></button> : <p className="muted">No active task</p>}</div><div className="detail-section"><span className="eyebrow">LAST SEEN</span><p>{new Date(selectedAgent.lastSeen).toLocaleTimeString()}</p></div><div className="actions"><button className="primary" onClick={() => message(selectedAgent.name)}>Message agent</button><button disabled={demo} onClick={() => act(() => api.pause(selectedAgent.name, selectedAgent.status !== 'paused'))}>{selectedAgent.status === 'paused' ? 'Resume agent' : 'Pause agent'}</button></div></>}
            </div></aside>}
        </div>
      </div>
      {error && <div className="toast" role="alert"><span>{error}</span><button className="icon-button" onClick={() => setError(null)} aria-label="Dismiss error"><Icon name="close" size={16} /></button></div>}
    </div>
  </AgentRoster.Provider>;
}
