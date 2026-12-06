import type { AgentView, Job, Task, Message, Lock } from './hub/types.js';

export type HubEvent =
  | { type: 'agent'; agent: AgentView } | { type: 'job'; job: Job } | { type: 'task'; task: Task }
  | { type: 'message'; message: Message } | { type: 'lock'; path: string; lock: Lock | null }
  | { type: 'violation'; path: string; holder: string } | { type: 'edit'; path: string }
  | { type: 'nudge'; agent: string } | { type: 'queued'; agent: string };

export class Bus {
  private listeners = new Set<(e: HubEvent) => void>();
  emit(e: HubEvent): void {
    for (const fn of [...this.listeners]) {
      try { fn(e); } catch { /* a bad listener must not break the hub */ }
    }
  }
  on(fn: (e: HubEvent) => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }
}
