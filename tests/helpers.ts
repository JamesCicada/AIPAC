import { Hub } from '../src/hub/hub.js';
import { Bus, type HubEvent } from '../src/bus.js';
import { openDb } from '../src/db.js';
import { DEFAULT_CONFIG, type Config } from '../src/config.js';

export interface MakeHubOpts { projectRoot?: string; dbFile?: string }

export function makeHub(cfg: Partial<Config> = {}, opts: MakeHubOpts = {}) {
  const bus = new Bus();
  const events: HubEvent[] = [];
  bus.on(e => events.push(e));
  let t = 1_700_000_000_000;
  const clock = { advance(ms: number) { t += ms; }, now: () => t };
  const config: Config = { ...DEFAULT_CONFIG, ...cfg, agents: { ...(cfg.agents ?? {}) } };
  const db = openDb(opts.dbFile ?? ':memory:');
  const hub = new Hub(db, bus, config, opts.projectRoot ?? process.cwd(), clock.now);
  return { hub, bus, clock, events, db };
}
