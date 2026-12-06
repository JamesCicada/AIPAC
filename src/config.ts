import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface AgentOverride { strengths?: string; tags?: string[]; pollSeconds?: number; nudge?: boolean }
export interface Config {
  port: number; review: boolean; pollSeconds: number; quietAfterSeconds: number;
  offlineAfterSeconds: number; lockTtlSeconds: number; inProgressLockTtlSeconds: number;
  agents: Record<string, AgentOverride>;
}

export const DEFAULT_CONFIG: Config = {
  port: 7777, review: true, pollSeconds: 50, quietAfterSeconds: 180,
  offlineAfterSeconds: 1800, lockTtlSeconds: 600, inProgressLockTtlSeconds: 1800, agents: {},
};

export function loadConfig(projectRoot: string): Config {
  const file = join(projectRoot, 'aipac.config.json');
  const base: Config = { ...DEFAULT_CONFIG, agents: {} };
  if (!existsSync(file)) return base;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`Invalid aipac.config.json (${file}): ${(e as Error).message}`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Invalid aipac.config.json (${file}): expected a JSON object`);
  }
  const { agents, ...rest } = raw as Partial<Config>;
  return { ...base, ...rest, agents: { ...base.agents, ...(agents ?? {}) } };
}
