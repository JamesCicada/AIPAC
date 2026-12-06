import type { StateSnapshot } from './state';

export const token = (): string => new URLSearchParams(location.search).get('token') ?? '';

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method,
    headers: { 'x-aipac-token': token(), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json: { message?: unknown } | null = null;
  try { json = text ? JSON.parse(text) : null; } catch {
    throw new Error(`request failed (${r.status})`);
  }
  if (!r.ok) throw new Error(typeof json?.message === 'string' ? json.message : `request failed (${r.status})`);
  return json as T;
}

const enc = encodeURIComponent;
export const api = {
  state: () => call<StateSnapshot>('GET', '/api/state'),
  message: (to: string, body: string, task?: string) => call('POST', '/api/message', { to, body, task }),
  createTask: (b: { job?: string; title: string; description: string; assignee?: string; dependsOn?: string[] }) => call('POST', '/api/task', b),
  assign: (id: string, assignee: string) => call('POST', `/api/task/${enc(id)}/assign`, { assignee }),
  cancel: (id: string) => call('POST', `/api/task/${enc(id)}/cancel`),
  review: (id: string, approve: boolean, feedback?: string) => call('POST', `/api/task/${enc(id)}/review`, { approve, feedback }),
  taskReview: (id: string, review: boolean) => call('POST', `/api/task/${enc(id)}/review-mode`, { review }),
  lead: (job: string, lead: string) => call('POST', `/api/job/${enc(job)}/lead`, { lead }),
  jobReview: (job: string, review: boolean) => call('POST', `/api/job/${enc(job)}/review-mode`, { review }),
  pause: (name: string, paused: boolean) => call('POST', `/api/agent/${enc(name)}/pause`, { paused }),
  release: (path: string) => call('POST', '/api/lock/release', { path }),
};

export function openSocket(onEvent: (e: unknown) => void, onOpen: () => void, onClose: () => void): () => void {
  let ws: WebSocket | null = null;
  let stopped = false;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const delays = [1000, 2000, 5000];
  const connect = (): void => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws?token=${enc(token())}`);
    ws.onopen = () => { attempt = 0; onOpen(); };
    ws.onmessage = m => { try { onEvent(JSON.parse(String(m.data))); } catch { /* ignore malformed frame */ } };
    ws.onclose = () => {
      if (stopped) return;
      onClose();
      timer = setTimeout(connect, delays[Math.min(attempt++, delays.length - 1)]);
    };
  };
  connect();
  return () => { stopped = true; clearTimeout(timer); ws?.close(); };
}
