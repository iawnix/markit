import type { Locale } from './contracts';
import { message } from './i18n';
import type { PluginWorkerHost } from '../../../packages/plugin-sdk/src/worker-host';

export type SidebarTab = 'files' | 'outline' | 'search' | 'plugin';

export interface PluginPanelItem {
  id: string;
  title: string;
  meta?: string;
  command?: { id: string; args?: unknown[] };
}

export interface PluginPanelContent {
  status?: string;
  items?: PluginPanelItem[];
  citations?: Record<string, number>;
}

export interface PluginCommandContribution {
  pluginId: string;
  id: string;
  title: string;
  shortcut?: string;
  visible?: boolean;
  host: PluginWorkerHost;
}

export interface PluginPanelContribution {
  pluginId: string;
  id: string;
  title: string;
  attribution?: string;
  searchCommand?: string;
  content?: PluginPanelContent;
}

export interface PendingCloseState {
  id: string;
  title: string;
  windowClose?: boolean;
}

export interface ImagePreviewState {
  path: string;
  url: string;
}

export const FONT_STACKS = {
  system: 'ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", "DejaVu Sans Mono", "Noto Sans Mono CJK SC", monospace',
  noto: '"Noto Sans Mono", "Noto Sans Mono CJK SC", "Noto Sans CJK SC", "DejaVu Sans Mono", monospace',
  sarasa: '"Sarasa Mono SC", "Sarasa Mono", "Noto Sans Mono CJK SC", "Noto Sans CJK SC", "DejaVu Sans Mono", monospace',
  jetbrains: '"JetBrains Mono", "Noto Sans Mono CJK SC", "Noto Sans CJK SC", "DejaVu Sans Mono", monospace',
} as const;

export type EditorFont = keyof typeof FONT_STACKS;
export type Theme = 'system' | 'light' | 'dark';

export const SIDEBAR_DEFAULT_WIDTH = 300;
export const SIDEBAR_MIN_WIDTH = 220;
export const SIDEBAR_MAX_WIDTH = 460;

export function clampSidebarWidth(value: number) {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, value));
}

export function titleFor(path: string | null, locale: Locale) {
  return path?.split(/[\\/]/).at(-1) || message(locale, 'untitled');
}
