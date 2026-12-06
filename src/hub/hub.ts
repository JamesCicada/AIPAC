import type Database from 'better-sqlite3';
import type { Bus } from '../bus.js';
import type { Config } from '../config.js';
import type { AgentView, HubCtx, Job, Task, TaskStatus } from './types.js';
import * as agents from './agents.js';
import * as tk from './tasks.js';

export class Hub {
  readonly ctx: HubCtx;
  constructor(db: Database.Database, bus: Bus, config: Config, projectRoot: string, now: () => number = Date.now) {
    this.ctx = { db, bus, config, projectRoot, now };
  }
  join(name: string, vendor: string, strengths: string, tags: string[] = []): { agent: AgentView; roster: AgentView[] } {
    return agents.join(this.ctx, name, vendor, strengths, tags);
  }
  touch(agent: string): void { agents.touch(this.ctx, agent); }
  agent(name: string): AgentView { return agents.getAgent(this.ctx, name); }
  roster(): AgentView[] { return agents.roster(this.ctx); }
  setPaused(name: string, paused: boolean): void { agents.setPaused(this.ctx, name, paused); }

  startJob(actor: string, goal: string, review?: boolean): Job { return tk.startJob(this.ctx, actor, goal, review); }
  createTask(actor: string, t: Parameters<typeof tk.createTask>[2]): Task { return tk.createTask(this.ctx, actor, t); }
  assignTask(actor: string, taskId: string, assignee: string): Task { return tk.assignTask(this.ctx, actor, taskId, assignee); }
  updateTask(actor: string, taskId: string, status: 'in_progress' | 'blocked' | 'review' | 'failed', result?: string): Task {
    return tk.updateTask(this.ctx, actor, taskId, status, result);
  }
  reviewTask(actor: string, taskId: string, approve: boolean, feedback?: string): Task {
    return tk.reviewTask(this.ctx, actor, taskId, approve, feedback);
  }
  cancelTask(actor: string, taskId: string): Task { return tk.cancelTask(this.ctx, actor, taskId); }
  setLead(jobId: string, lead: string): Job { return tk.setLead(this.ctx, jobId, lead); }
  setReview(target: { job: string } | { task: string }, review: boolean): void { tk.setReview(this.ctx, target, review); }
  effectiveReview(task: Task): boolean { return tk.effectiveReview(this.ctx, task); }
  isDeliverable(task: Task): boolean { return tk.isDeliverable(this.ctx, task); }
  jobs(): Job[] { return tk.jobs(this.ctx); }
  tasks(jobId?: string): Task[] { return tk.tasks(this.ctx, jobId); }
  task(id: string): Task { return tk.getTask(this.ctx, id); }
  onTaskTransition(fn: (task: Task, from: TaskStatus) => void): void { tk.onTaskTransition(this.ctx, fn); }
}
