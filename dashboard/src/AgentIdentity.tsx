import { createContext, useContext, type CSSProperties } from 'react';
import { Antigravity, ClaudeCode, Codex, Cursor, GeminiCLI, GithubCopilot, OpenCode, Windsurf } from '@lobehub/icons';
import type { AgentView } from '../../src/hub/types';

// Names identify the runtime; vendor is a fallback for custom agent names.
const brands = [
  { id: 'claude', label: 'Claude Code', aliases: ['claude', 'anthropic'], color: '#a54728', dark: '#efaa8d', Icon: ClaudeCode },
  { id: 'codex', label: 'Codex', aliases: ['codex', 'openai', 'chatgpt'], color: '#087b61', dark: '#63d7b5', Icon: Codex },
  { id: 'antigravity', label: 'Antigravity', aliases: ['antigravity'], color: '#a33c99', dark: '#e99ce2', Icon: Antigravity },
  { id: 'gemini', label: 'Gemini CLI', aliases: ['gemini', 'google'], color: '#285fc5', dark: '#91b8ff', Icon: GeminiCLI },
  { id: 'cursor', label: 'Cursor', aliases: ['cursor', 'anysphere'], color: '#6851b9', dark: '#bca8ff', Icon: Cursor },
  { id: 'windsurf', label: 'Windsurf', aliases: ['windsurf', 'codeium'], color: '#087c91', dark: '#70d7e9', Icon: Windsurf },
  { id: 'copilot', label: 'VS Code Copilot', aliases: ['copilot', 'github', 'vscode', 'visualstudiocode'], color: '#995900', dark: '#efbe70', Icon: GithubCopilot },
  { id: 'opencode', label: 'OpenCode', aliases: ['opencode'], color: '#586574', dark: '#b4c3d3', Icon: OpenCode },
];

export const AgentRoster = createContext<Record<string, AgentView>>({});
const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export function agentBrand(name: string, vendor = '') {
  for (const value of [name, vendor]) {
    const key = normalize(value);
    const match = brands.find(b => b.aliases.some(alias => key.includes(alias)));
    if (match) return match;
  }
  return undefined;
}

export function AgentIdentity({ name, avatar = false }: { name: string; avatar?: boolean }) {
  const roster = useContext(AgentRoster);
  const brand = agentBrand(name, roster[name]?.vendor);
  const Icon = brand?.Icon;
  // Unknown agents get a stable color and initial rather than a misleading provider logo.
  const hash = Array.from(name).reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 0) >>> 0;
  const hue = hash % 360;
  const style = {
    '--agent-color': brand?.color ?? `hsl(${hue} 55% 35%)`,
    '--agent-color-dark': brand?.dark ?? `hsl(${hue} 65% 75%)`,
  } as CSSProperties;
  return (
    <span className={`agent-identity${avatar ? ' with-avatar' : ''}`} style={style} title={brand?.label}>
      <span className="agent-mark" aria-hidden="true">
        {Icon ? <Icon size={avatar ? 22 : 14} /> : name.slice(0, 1).toUpperCase()}
      </span>
      <span className="agent-name">{name}</span>
    </span>
  );
}
