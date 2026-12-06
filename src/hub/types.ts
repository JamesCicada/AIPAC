import type Database from 'better-sqlite3';
import type { Bus } from '../bus.js';
import type { Config } from '../config.js';

export type AgentStatus = 'listening' | 'working' | 'paused' | 'quiet' | 'offline';
export interface AgentView {
  name: string; vendor: string; strengths: string; tags: string[];
  status: AgentStatus; currentTask: string | null; lastSeen: number; nudge: boolean;
}

export type TaskStatus = 'open' | 'assigned' | 'in_progress' | 'review' | 'done' | 'blocked' | 'failed' | 'cancelled';
export interface Job { id: string; goal: string; lead: string | null; review: boolean; status: 'active' | 'done' }
export interface Task {
  id: string; job: string; title: string; description: string; assignee: string | null;
  createdBy: string; status: TaskStatus; dependsOn: string[]; result: string | null; feedback: string | null;
  files: string[]; review: boolean | null; // null = inherit job
}
export interface Message { id: number; from: string; to: string; body: string; task: string | null; ts: number }
export type WorkItem = { kind: 'message'; message: Message } | { kind: 'task'; task: Task };
export type WaitResult = { type: 'work'; items: WorkItem[] } | { type: 'idle' } | { type: 'paused' };
export interface Lock { path: string; holder: string; task: string | null; claimedAt: number }

export class HubError extends Error {
  constructor(public code: string, message: string) { super(message); this.name = 'HubError'; }
}

export interface HubCtx {
  db: Database.Database;
  bus: Bus;
  config: Config;
  projectRoot: string;
  now: () => number;
}
