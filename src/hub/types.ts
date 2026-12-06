import type Database from 'better-sqlite3';
import type { Bus } from '../bus.js';
import type { Config } from '../config.js';

export type AgentStatus = 'listening' | 'working' | 'paused' | 'quiet' | 'offline';
export interface AgentView {
  name: string; vendor: string; strengths: string; tags: string[];
  status: AgentStatus; currentTask: string | null; lastSeen: number; nudge: boolean;
}

export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done' | 'blocked';
export interface Job { id: string; goal: string; lead: string | null; status: string; createdAt: number }
export interface Task {
  id: string; jobId: string; title: string; description: string; status: string;
  assignee: string | null; tags: string[]; dependsOn: string[]; files: string[];
  createdAt: number; updatedAt: number;
}
export interface Message {
  id: number; from: string; to: string | null; text: string; createdAt: number;
}
export interface Lock { path: string; holder: string; taskId: string | null; acquiredAt: number; expiresAt: number }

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
