import { useCallback, useEffect, useMemo, useState } from 'react';
import type { HubEvent } from '../../src/bus.js';
import { api, openSocket, token } from './api';
import { dismissNudge, initState, reduce, type DashState } from './state';
import { Agents } from './panels/Agents';
import { Locks } from './panels/Locks';
import { Tasks } from './panels/Tasks';
import { Feed } from './panels/Feed';

export type Act = (fn: () => Promise<unknown>) => void;

const jobNum = (id: string): number => Number(id.replace(/\D/g, '')) || 0;

export function App() {
  const [state, setState] = useState<DashState | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [jobSel, setJobSel] = useState<string | null>(null);
  const hasToken = token() !== '';

  const refetch = useCallback(async () => {
    try { setState(initState(await api.state())); setError(null); } catch (e) { setError((e as Error).message); }
  }, []);

  useEffect(() => {
    if (!hasToken) return;
    return openSocket(
      e => setState(s => (s ? reduce(s, e as HubEvent) : s)),
      () => { setConnected(true); void refetch(); },
      () => setConnected(false),
    );
  }, [hasToken, refetch]);

  const act: Act = useCallback(fn => {
    fn().then(() => setError(null), (e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 8000);
    return () => clearTimeout(t);
  }, [error]);

  const jobs = useMemo(() => {
    if (!state) return [];
    const withTasks = new Set(Object.values(state.tasks).map(t => t.job));
    return Object.values(state.jobs)
      .filter(j => j.id !== 'J0' || withTasks.has('J0'))
      .sort((a, b) => jobNum(b.id) - jobNum(a.id));
  }, [state]);

  if (!hasToken) {
    return <div className="gate">Open the dashboard link printed by <code>aipac start</code> (it includes the access token).</div>;
  }
  if (!state) return <div className="gate">{error ?? 'Loading…'}</div>;

  const job = jobs.find(j => j.id === jobSel) ?? jobs.find(j => j.status === 'active') ?? jobs[0] ?? null;
  const agentNames = Object.keys(state.agents).sort();
  const leadStatus = job?.lead ? state.agents[job.lead]?.status : undefined;
  const leadAway = job !== null && job.status === 'active' && (leadStatus === 'quiet' || leadStatus === 'offline');

  return (
    <div className="app">
      <header className="top">
        <h1>AIPAC</h1>
        <label>Job{' '}
          <select value={job?.id ?? ''} onChange={e => setJobSel(e.target.value)} disabled={!job}>
            {jobs.map(j => <option key={j.id} value={j.id}>{j.id === 'J0' ? 'J0 Unsorted' : `${j.id} ${j.goal.slice(0, 50)}`}{j.status === 'done' ? ' (done)' : ''}</option>)}
            {!job && <option value="">no jobs yet</option>}
          </select>
        </label>
        {job && job.id !== 'J0' && (
          <>
            <label>Lead{' '}
              <select value={job.lead ?? ''} onChange={e => act(() => api.lead(job.id, e.target.value))}>
                {!job.lead && <option value="" disabled>choose a lead…</option>}
                {agentNames.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            {leadAway && <span className="lead-away" role="status">lead {job.lead} is {leadStatus} — change lead</span>}
            <label className="check"><input type="checkbox" checked={job.review} onChange={e => act(() => api.jobReview(job.id, e.target.checked))} /> Review required</label>
          </>
        )}
        <span className="spacer" />
        {!connected && <span className="reconnect" role="status">reconnecting…</span>}
      </header>

      {state.nudges.map(n => (
        <div className="nudge" key={n} role="alert">
          <span>{n} has new work: tell it 'check AIPAC'</span>
          <button onClick={() => setState(s => (s ? dismissNudge(s, n) : s))} aria-label={`Dismiss ${n} banner`}>Dismiss</button>
        </div>
      ))}
      {error && <div className="toast" role="alert" onClick={() => setError(null)}>{error}</div>}

      <main className="cols">
        <section className="col">
          <Agents agents={state.agents} act={act} />
          <Locks locks={state.locks} act={act} />
        </section>
        <section className="col wide">
          <Tasks tasks={state.tasks} job={job} agents={agentNames} act={act} />
        </section>
        <section className="col">
          <Feed feed={state.feed} agents={agentNames} act={act} />
        </section>
      </main>
    </div>
  );
}
