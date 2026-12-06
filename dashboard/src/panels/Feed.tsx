import { useEffect, useRef, useState } from 'react';
import type { Act } from '../App';
import type { FeedItem } from '../state';
import { api } from '../api';
import { AgentIdentity } from '../AgentIdentity';

const time = (ts: number): string => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function Item({ item }: { item: FeedItem }) {
  if (item.kind === 'violation') {
    return <div className="feed-item violation"><strong>Violation</strong> <span className="mono">{item.path}</span> was edited without the lock (held by <AgentIdentity name={item.holder} />) <span className="ts">{time(item.ts)}</span></div>;
  }
  if (item.kind === 'edit') {
    return <div className="feed-item edit muted"><span className="mono">{item.path}</span> edited <span className="ts">{time(item.ts)}</span></div>;
  }
  const m = item.message;
  const cls = m.from === 'human' ? 'human' : m.from === 'aipac' ? 'system' : '';
  return (
    <div className={`feed-item ${cls}`}>
      <div className="meta">{cls ? <strong>{m.from}</strong> : <AgentIdentity name={m.from} />} → {['all', 'lead', 'human'].includes(m.to) ? m.to : <AgentIdentity name={m.to} />}{m.task ? ` · ${m.task}` : ''} <span className="ts">{time(m.ts)}</span></div>
      <div className="body">{m.body}</div>
    </div>
  );
}

export function Feed({ feed, agents, act, composeTo, readOnly = false }: { feed: FeedItem[]; agents: string[]; act: Act; composeTo?: string; readOnly?: boolean }) {
  const [to, setTo] = useState('all');
  const [body, setBody] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (composeTo) { setTo(composeTo); input.current?.focus(); } }, [composeTo]);

  useEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [feed]);

  useEffect(() => {
    const h = (e: Event): void => { setTo((e as CustomEvent<string>).detail); input.current?.focus(); };
    window.addEventListener('aipac:compose', h);
    return () => window.removeEventListener('aipac:compose', h);
  }, []);

  const send = (): void => {
    const text = body.trim();
    if (!text) return;
    act(() => api.message(to, text));
    setBody('');
  };

  return (
    <div className="panel feed">
      <h2>Feed</h2>
      <div className="feed-list" ref={box} onScroll={() => { const el = box.current!; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
        {feed.length === 0 && <p className="empty">Nothing yet.</p>}
        {feed.map((it, i) => <Item key={it.kind === 'message' ? `m${it.message.id}` : `${it.kind}${i}`} item={it} />)}
      </div>
      <fieldset className="composer" disabled={readOnly}>
        <select value={to} onChange={e => setTo(e.target.value)} aria-label="Send to">
          <option value="all">all</option>
          <option value="lead">lead</option>
          {agents.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <textarea ref={input} rows={2} placeholder="Message agents… (Ctrl+Enter to send)" value={body}
          onChange={e => setBody(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } }} />
        <button className="ok" onClick={send} disabled={!body.trim()}>Send</button>
      </fieldset>
    </div>
  );
}
