import type Database from 'better-sqlite3';
import type { Bus } from '../bus.js';
import type { Config } from '../config.js';
import type { AgentView, HubCtx } from './types.js';
import * as agents from './agents.js';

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
}
