import type { ReactNode } from 'react';

export type View = 'overview' | 'tasks' | 'agents' | 'activity' | 'locks';
export function Icon({ name, size = 18 }: { name: View | 'close' | 'arrow' | 'search' | 'sun' | 'moon' | 'plus'; size?: number }) {
  const paths: Record<string, ReactNode> = {
    overview: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
    tasks: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="m8 8 1 1 2-2m2 1h3M8 13h8M8 17h5" /></>,
    agents: <><circle cx="9" cy="8" r="3" /><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 5" /></>,
    activity: <path d="M3 12h4l3-8 4 16 3-8h4" />,
    locks: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2" /></>,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
    search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></>,
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></>,
    moon: <path d="M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10Z" />,
    plus: <path d="M12 5v14M5 12h14" />,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export const STATUS_LABEL: Record<string, string> = {
  review: 'In review', in_progress: 'In progress', assigned: 'Assigned', open: 'Open', blocked: 'Blocked',
  failed: 'Failed', done: 'Done', cancelled: 'Cancelled', working: 'Working', listening: 'Listening',
  quiet: 'Quiet', offline: 'Offline', paused: 'Paused',
};
export function Status({ value }: { value: string }) {
  return <span className={`status s-${value}`}><span className="dot" />{STATUS_LABEL[value] ?? value}</span>;
}
