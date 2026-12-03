import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { isTauriRuntime, readPluginPackage } from '../bridge';
import type { DocumentSnapshot, Locale } from '../contracts';
import { message } from '../i18n';
import { requiresPrompt } from '../../../../packages/plugin-sdk/src/permissions';
import { PluginRegistry, type InstalledPlugin } from '../../../../packages/plugin-sdk/src/registry';
import { loadPluginEntry, removePluginEntry, savePluginEntry } from '../../../../packages/plugin-sdk/src/package-store';
import { PluginWorkerHost } from '../../../../packages/plugin-sdk/src/worker-host';
import type { PluginCommandContribution, PluginPanelContent, PluginPanelContribution, PluginPanelItem } from '../types';

function loadStoredPlugins(): InstalledPlugin[] {
  try {
    return new PluginRegistry(JSON.parse(localStorage.getItem('markit.plugins') || '[]')).list();
  } catch {
    return [];
  }
}

function sanitizePanelContent(raw: { status?: unknown; items?: unknown; citations?: unknown } | undefined): PluginPanelContent {
  const citations = raw?.citations && typeof raw.citations === 'object'
    ? Object.fromEntries(
      Object.entries(raw.citations as Record<string, unknown>)
        .filter(([key, value]) => /^[A-Z0-9]{8}$/u.test(key) && Number.isInteger(value) && Number(value) > 0)
        .slice(0, 500),
    ) as Record<string, number>
    : undefined;
  return {
    status: typeof raw?.status === 'string' ? raw.status.slice(0, 1000) : undefined,
    items: Array.isArray(raw?.items)
      ? raw.items
        .filter((item): item is PluginPanelItem => Boolean(item && typeof item === 'object' && typeof (item as PluginPanelItem).id === 'string' && typeof (item as PluginPanelItem).title === 'string'))
        .slice(0, 100)
      : [],
    citations,
  };
}

interface Options {
  locale: Locale;
  documentsRef: MutableRefObject<DocumentSnapshot[]>;
  activeIdRef: MutableRefObject<string | null>;
  pluginInputRef: MutableRefObject<HTMLInputElement | null>;
  setDocuments(update: DocumentSnapshot[] | ((current: DocumentSnapshot[]) => DocumentSnapshot[])): void;
}

export function usePluginManager({ locale, documentsRef, activeIdRef, pluginInputRef, setDocuments }: Options) {
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const pluginHostsRef = useRef(new Map<string, PluginWorkerHost>());
  const [plugins, setPlugins] = useState<InstalledPlugin[]>(loadStoredPlugins);
  const pluginsRef = useRef(plugins);
  pluginsRef.current = plugins;
  const [pluginError, setPluginError] = useState('');
  const [pluginCommands, setPluginCommands] = useState<PluginCommandContribution[]>([]);
  const [pluginPanels, setPluginPanels] = useState<PluginPanelContribution[]>([]);
  const [selectedPluginPanel, setSelectedPluginPanel] = useState<PluginPanelContribution | null>(null);

  const citationMap = useMemo(() => {
    const panel = pluginPanels.find(item => item.id === 'references');
    return panel?.content?.citations || {};
  }, [pluginPanels]);

  function persistPlugins(next: InstalledPlugin[]) {
    pluginsRef.current = next;
    setPlugins(next);
    localStorage.setItem('markit.plugins', JSON.stringify(next));
  }

  function updatePluginRegistry(mutate: (registry: PluginRegistry) => void) {
    const registry = new PluginRegistry(pluginsRef.current);
    mutate(registry);
    persistPlugins(registry.list());
  }

  function clearPluginContributions(pluginId: string) {
    setPluginCommands(current => current.filter(command => command.pluginId !== pluginId));
    setPluginPanels(current => current.filter(panel => panel.pluginId !== pluginId));
    setSelectedPluginPanel(current => current?.pluginId === pluginId ? null : current);
  }

  async function activatePlugin(plugin: InstalledPlugin, approvedPermissions: InstalledPlugin['manifest']['permissions'] = []): Promise<void> {
    if (pluginHostsRef.current.has(plugin.manifest.id)) return;
    const entrySource = await loadPluginEntry(plugin.manifest.id);
    if (!entrySource) throw new Error('Plugin package contents are unavailable. Reinstall the plugin.');
    const host = new PluginWorkerHost({
      manifest: plugin.manifest,
      entrySource,
      approvedPermissions,
      confirmPermission: async permission => window.confirm(`${message(localeRef.current, 'pluginPermissionPrompt')}\n${permission}`),
      handleRequest: async (method, args) => {
        if (method === 'document.read') return documentsRef.current.find(item => item.id === activeIdRef.current) || null;
        if (method === 'document.update') {
          const source = args[0];
          if (typeof source !== 'string' || !activeIdRef.current) throw new Error('No active document is available.');
          setDocuments(current => current.map(item => item.id === activeIdRef.current ? { ...item, source, dirty: source !== item.savedSource } : item));
          return null;
        }
        if (method === 'settings.get') {
          const key = args[0];
          if (typeof key !== 'string' || !/^[a-zA-Z0-9._-]{1,100}$/u.test(key)) throw new Error('Plugin setting key is invalid.');
          return localStorage.getItem(`markit.plugin.${plugin.manifest.id}.${key}`);
        }
        if (method === 'settings.set') {
          const [key, value] = args;
          if (typeof key !== 'string' || !/^[a-zA-Z0-9._-]{1,100}$/u.test(key) || typeof value !== 'string') throw new Error('Plugin setting is invalid.');
          if (value.length > 512 * 1024) throw new Error('Plugin setting exceeds the 512 KiB limit.');
          localStorage.setItem(`markit.plugin.${plugin.manifest.id}.${key}`, value);
          return null;
        }
        if (method === 'network.fetch') {
          const [rawUrl, rawInit] = args;
          if (typeof rawUrl !== 'string') throw new Error('Plugin network URL is invalid.');
          const url = new URL(rawUrl);
          if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.port !== '23119') {
            throw new Error('Plugin network access is limited to Zotero at localhost:23119.');
          }
          const init = rawInit && typeof rawInit === 'object' ? rawInit as { method?: string; headers?: Record<string, string>; body?: string } : {};
          const methodName = init.method || 'GET';
          if (methodName !== 'GET' && methodName !== 'POST') throw new Error('Plugin network method is not allowed.');
          if (init.body && init.body.length > 128 * 1024) throw new Error('Plugin request body exceeds the 128 KiB limit.');
          const controller = new AbortController();
          const timeout = window.setTimeout(() => controller.abort(), 10_000);
          try {
            const response = await fetch(url, { method: methodName, headers: init.headers, body: init.body, signal: controller.signal });
            const bytes = new Uint8Array(await response.arrayBuffer());
            if (bytes.byteLength > 8 * 1024 * 1024) throw new Error('Plugin response exceeds the 8 MiB limit.');
            return { status: response.status, headers: { 'content-type': response.headers.get('content-type') || '' }, body: new TextDecoder().decode(bytes) };
          } finally {
            window.clearTimeout(timeout);
          }
        }
        if (method === 'commands.register') {
          const descriptor = args[0];
          if (!descriptor || typeof descriptor !== 'object' || typeof (descriptor as { id?: unknown }).id !== 'string' || typeof (descriptor as { title?: unknown }).title !== 'string') {
            throw new Error('Plugin command descriptor is invalid.');
          }
          const command = descriptor as { id: string; title: string; shortcut?: string; visible?: boolean };
          setPluginCommands(current => [...current.filter(item => !(item.pluginId === plugin.manifest.id && item.id === command.id)), { ...command, pluginId: plugin.manifest.id, host }]);
          return null;
        }
        if (method === 'commands.unregister') {
          const id = args[0];
          if (typeof id === 'string') setPluginCommands(current => current.filter(item => !(item.pluginId === plugin.manifest.id && item.id === id)));
          return null;
        }
        if (method === 'panels.register') {
          const descriptor = args[0];
          if (!descriptor || typeof descriptor !== 'object' || typeof (descriptor as { id?: unknown }).id !== 'string' || typeof (descriptor as { title?: unknown }).title !== 'string') {
            throw new Error('Plugin panel descriptor is invalid.');
          }
          const panel = descriptor as { id: string; title: string; attribution?: string; searchCommand?: string; initialContent?: { status?: unknown; items?: unknown; citations?: unknown } };
          const initialContent = sanitizePanelContent(panel.initialContent);
          setPluginPanels(current => [...current.filter(item => !(item.pluginId === plugin.manifest.id && item.id === panel.id)), { ...panel, pluginId: plugin.manifest.id, content: initialContent }]);
          return null;
        }
        if (method === 'panels.update') {
          const [panelId, rawContent] = args;
          if (typeof panelId !== 'string' || !rawContent || typeof rawContent !== 'object') throw new Error('Plugin panel update is invalid.');
          const nextContent = sanitizePanelContent(rawContent as { status?: unknown; items?: unknown; citations?: unknown });
          setPluginPanels(current => current.map(panel => panel.pluginId === plugin.manifest.id && panel.id === panelId ? { ...panel, content: nextContent } : panel));
          return null;
        }
        if (method === 'panels.unregister') {
          const id = args[0];
          if (typeof id === 'string') setPluginPanels(current => current.filter(item => !(item.pluginId === plugin.manifest.id && item.id === id)));
          return null;
        }
        throw new Error(`Unsupported plugin request: ${method}`);
      },
    });
    try {
      await host.activate();
    } catch (error) {
      await host.deactivate().catch(() => undefined);
      throw error;
    }
    pluginHostsRef.current.set(plugin.manifest.id, host);
  }

  useEffect(() => {
    setSelectedPluginPanel(current => current ? pluginPanels.find(panel => panel.pluginId === current.pluginId && panel.id === current.id) || current : null);
  }, [pluginPanels]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all(pluginsRef.current.filter(plugin => plugin.enabled).map(async plugin => {
      try {
        if (!cancelled) await activatePlugin(plugin);
      } catch (error) {
        if (!cancelled) {
          updatePluginRegistry(registry => {
            registry.setEnabled(plugin.manifest.id, false);
            registry.setError(plugin.manifest.id, error instanceof Error ? error.message : String(error));
          });
        }
      }
    }));
    return () => {
      cancelled = true;
      for (const host of pluginHostsRef.current.values()) void host.deactivate().catch(() => undefined);
      pluginHostsRef.current.clear();
    };
  }, []);

  async function installPlugin(bytes: Uint8Array) {
    try {
      const { parsePluginPackage } = await import('../../../../packages/plugin-sdk/src/package');
      const packaged = await parsePluginPackage(bytes);
      await savePluginEntry(packaged.manifest.id, packaged.entrySource);
      updatePluginRegistry(registry => { registry.install(packaged.manifest, packaged); });
      setPluginError('');
    } catch (error) {
      setPluginError(error instanceof Error ? error.message : String(error));
    }
  }

  async function choosePlugin() {
    setPluginError('');
    if (!isTauriRuntime) { pluginInputRef.current?.click(); return; }
    try {
      const selection = await open({ multiple: false, directory: false, filters: [{ name: 'Markit plugin', extensions: ['markit-plugin'] }] });
      if (typeof selection === 'string') await installPlugin(await readPluginPackage(selection));
    } catch (error) {
      setPluginError(error instanceof Error ? error.message : String(error));
    }
  }

  async function togglePlugin(plugin: InstalledPlugin) {
    try {
      if (plugin.enabled) {
        const host = pluginHostsRef.current.get(plugin.manifest.id);
        if (host) await host.deactivate();
        pluginHostsRef.current.delete(plugin.manifest.id);
        clearPluginContributions(plugin.manifest.id);
      } else {
        const approved = plugin.manifest.permissions.filter(requiresPrompt);
        if (approved.length && !window.confirm(`${message(localeRef.current, 'pluginPermissionPrompt')}\n${approved.join(', ')}`)) return;
        await activatePlugin(plugin, approved);
      }
      updatePluginRegistry(registry => {
        registry.setEnabled(plugin.manifest.id, !plugin.enabled);
        registry.setError(plugin.manifest.id, undefined);
      });
    } catch (error) {
      clearPluginContributions(plugin.manifest.id);
      updatePluginRegistry(registry => {
        registry.setEnabled(plugin.manifest.id, false);
        registry.setError(plugin.manifest.id, error instanceof Error ? error.message : String(error));
      });
      setPluginError(error instanceof Error ? error.message : String(error));
    }
  }

  async function removePlugin(plugin: InstalledPlugin) {
    const host = pluginHostsRef.current.get(plugin.manifest.id);
    if (host) await host.deactivate().catch(() => undefined);
    pluginHostsRef.current.delete(plugin.manifest.id);
    clearPluginContributions(plugin.manifest.id);
    await removePluginEntry(plugin.manifest.id).catch(() => undefined);
    updatePluginRegistry(registry => { registry.remove(plugin.manifest.id); });
  }

  async function runPluginCommand(command: PluginCommandContribution, args: unknown[] = []) {
    try {
      await command.host.executeCommand(command.id, args);
    } catch (error) {
      setPluginError(error instanceof Error ? error.message : String(error));
    }
  }

  function runPanelAction(panel: PluginPanelContribution, action: { id: string; args?: unknown[] }) {
    const command = pluginCommands.find(item => item.pluginId === panel.pluginId && item.id === action.id);
    if (command) void runPluginCommand(command, action.args || []);
  }

  return {
    plugins,
    pluginError,
    pluginCommands,
    pluginPanels,
    selectedPluginPanel,
    setSelectedPluginPanel,
    citationMap,
    installPlugin,
    choosePlugin,
    togglePlugin,
    removePlugin,
    runPluginCommand,
    runPanelAction,
  };
}
