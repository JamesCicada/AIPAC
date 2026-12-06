// Pure dashboard state. No DOM types here: tests import this file under the Node tsconfig.
import type { HubEvent } from '../../src/bus.js';
import type { AgentView, Job, Task, Message, Lock } from '../../src/hub/types.js';

export type FeedItem =
  | { kind: 'message'; message: Message }
  | { kind: 'violation'; path: string; holder: string; ts: number }
  | { kind: 'edit'; path: string; ts: number };

export interface StateSnapshot { agents: AgentView[]; jobs: Job[]; tasks: Task[]; locks: Lock[]; messages: Message[] }

export interface DashState {
  agents: Record<string, AgentView>; jobs: Record<string, Job>; tasks: Record<string, Task>;
  locks: Record<string, Lock>; feed: FeedItem[]; nudges: string[];
}

export const FEED_CAP = 500;

const index = <T>(xs: T[], key: (x: T) => string): Record<string, T> => {
  const out: Record<string, T> = {};
  for (const x of xs) out[key(x)] = x;
  return out;
};

const pushFeed = (feed: FeedItem[], item: FeedItem): FeedItem[] => {
  const next = [...feed, item];
  return next.length > FEED_CAP ? next.slice(next.length - FEED_CAP) : next;
};

export function initState(s: StateSnapshot): DashState {
  return {
    agents: index(s.agents, a => a.name), jobs: index(s.jobs, j => j.id), tasks: index(s.tasks, t => t.id),
    locks: index(s.locks, l => l.path),
    feed: s.messages.slice(-FEED_CAP).map(message => ({ kind: 'message' as const, message })),
    nudges: [],
  };
}

export function reduce(s: DashState, e: HubEvent): DashState {
  switch (e.type) {
    case 'agent':
      return {
        ...s, agents: { ...s.agents, [e.agent.name]: e.agent },
        nudges: e.agent.status === 'working' ? s.nudges.filter(n => n !== e.agent.name) : s.nudges,
      };
    case 'job': return { ...s, jobs: { ...s.jobs, [e.job.id]: e.job } };
    case 'task': return { ...s, tasks: { ...s.tasks, [e.task.id]: e.task } };
    case 'message': return { ...s, feed: pushFeed(s.feed, { kind: 'message', message: e.message }) };
    case 'lock': {
      const locks = { ...s.locks };
      if (e.lock) locks[e.path] = e.lock; else delete locks[e.path];
      return { ...s, locks };
    }
    case 'violation': return { ...s, feed: pushFeed(s.feed, { kind: 'violation', path: e.path, holder: e.holder, ts: Date.now() }) };
    case 'edit': return { ...s, feed: pushFeed(s.feed, { kind: 'edit', path: e.path, ts: Date.now() }) };
    case 'nudge': return s.nudges.includes(e.agent) ? s : { ...s, nudges: [...s.nudges, e.agent] };
    case 'queued': return s;
  }
}

export const dismissNudge = (s: DashState, agent: string): DashState =>
  ({ ...s, nudges: s.nudges.filter(n => n !== agent) });
