import type Database from 'better-sqlite3';
import type { Bus } from '../bus.js';
import type { Config } from '../config.js';
import type { AgentView, HubCtx, Job, Lock, Message, Task, TaskStatus, WaitResult, WorkItem } from './types.js';
import * as agents from './agents.js';
import * as tk from './tasks.js';
import * as lk from './locks.js';
import * as msg from './messages.js';
import * as dl from './delivery.js';
import { normalizePath } from './paths.js';
import { HubError } from './types.js';

export class Hub {
  readonly ctx: HubCtx;
  constructor(db: Database.Database, bus: Bus, config: Config, projectRoot: string, now: () => number = Date.now) {
    this.ctx = { db, bus, config, projectRoot, now };
    lk.registerLockRelease(this.ctx, fn => this.onTaskTransition(fn));
    dl.registerTaskQueue(this.ctx, fn => tk.onTaskTransition(this.ctx, fn));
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

  claimFiles(agent: string, paths: string[], task?: string): ReturnType<typeof lk.claimFiles> {
    return lk.claimFiles(this.ctx, agent, paths, task);
  }
  releaseFiles(agent: string, paths: string[]): string[] { return lk.releaseFiles(this.ctx, agent, paths); }
  forceRelease(path: string): void { lk.forceRelease(this.ctx, path); }
  locks(): Lock[] { return lk.locks(this.ctx); }
  lockHolder(path: string): Lock | null { return lk.lockHolder(this.ctx, path); }
  sweep(): void { lk.sweep(this.ctx); }

  /** Called by the file watcher with an absolute path. A locked file is a violation only when the lock's task is
   *  not in_progress (otherwise we assume the holder wrote it). */
  recordEdit(absPath: string): 'violation' | 'edit' | 'unclaimed' | 'ignored' {
    let p: string;
    try { p = normalizePath(this.ctx.projectRoot, absPath); } catch (e) {
      if (e instanceof HubError) return 'ignored';
      throw e;
    }
    if (/^(\.git|\.aipac|node_modules)(\/|$)/.test(p)) return 'ignored';
    const lock = this.lockHolder(p);
    if (!lock) { this.ctx.bus.emit({ type: 'edit', path: p }); return 'unclaimed'; }
    if (lock.task !== null && this.task(lock.task).status === 'in_progress') {
      this.ctx.bus.emit({ type: 'edit', path: p });
      return 'edit';
    }
    this.ctx.bus.emit({ type: 'violation', path: p, holder: lock.holder });
    const body = `⚠ ${p} changed while locked by ${lock.holder}`;
    const lead = lock.task !== null ? this.jobs().find(j => j.id === this.task(lock.task!).job)?.lead ?? null : null;
    const to = new Set<string>([lock.holder, lead ?? 'human']);
    for (const r of to) this.sendMessage('aipac', r, body, lock.task ?? undefined);
    return 'violation';
  }

  sendMessage(from: string, to: string, body: string, task?: string): Message {
    return msg.sendMessage(this.ctx, from, to, body, task);
  }
  messages(limit?: number): Message[] { return msg.messages(this.ctx, limit); }
  waitForWork(agent: string, timeoutMs: number, signal?: AbortSignal): Promise<WaitResult> {
    return dl.waitForWork(this.ctx, agent, timeoutMs, signal);
  }
  pending(agent: string): WorkItem[] { return dl.pending(this.ctx, agent); }
}
