import type { MarkitPluginContext, MarkitPlugin } from './index';
import type { PluginManifest, PluginPermission } from '../../contracts/src/index';
import { requiresPrompt } from './permissions';

interface RequestMessage { type: 'request'; id: string; method: string; args: unknown[] }
interface ResponseMessage { type: 'response'; id: string; ok: boolean; value?: unknown; error?: string }

export interface PluginHostOptions {
  manifest: PluginManifest;
  entrySource: string;
  approvedPermissions?: PluginPermission[];
  confirmPermission(permission: PluginPermission): Promise<boolean>;
  handleRequest(method: string, args: unknown[]): Promise<unknown>;
}

const DEACTIVATE_TIMEOUT_MS = 3000;

/** Runs third-party plugin code without exposing the application DOM or Tauri invoke directly. */
export class PluginWorkerHost {
  private readonly worker: Worker;
  private readonly pending = new Map<string, { resolve(value: unknown): void; reject(error: Error): void }>();
  private readonly approvedPermissions: Set<PluginPermission>;
  private terminated = false;

  constructor(private readonly options: PluginHostOptions) {
    this.approvedPermissions = new Set(options.approvedPermissions || []);
    this.worker = new Worker(new URL('./worker-entry.ts', import.meta.url), { type: 'module' });
    this.worker.addEventListener('message', event => { void this.handleMessage(event.data as RequestMessage | ResponseMessage); });
    this.worker.addEventListener('error', event => { this.rejectAll(new Error(event.message || 'Plugin worker failed.')); });
  }

  async activate(): Promise<void> {
    await this.request('activate', [this.options.manifest, this.options.entrySource]);
  }

  async deactivate(): Promise<void> {
    if (this.terminated) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.request('deactivate', []),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Plugin deactivation timed out.')), DEACTIVATE_TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      this.terminate();
    }
  }

  terminate(): void {
    if (this.terminated) return;
    this.terminated = true;
    this.worker.terminate();
    this.rejectAll(new Error('Plugin worker terminated.'));
  }

  async executeCommand(id: string, args: unknown[] = []): Promise<void> {
    await this.request('command.execute', [id, args]);
  }

  private rejectAll(error: Error) {
    for (const request of this.pending.values()) request.reject(error);
    this.pending.clear();
  }

  private async handleMessage(message: RequestMessage | ResponseMessage) {
    if (this.terminated) return;
    if (message.type === 'response') {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      message.ok ? pending.resolve(message.value) : pending.reject(new Error(message.error || 'Plugin request failed.'));
      return;
    }
    if (message.method.startsWith('panels.')) {
      const panelId = message.method === 'panels.register'
        ? (message.args[0] && typeof message.args[0] === 'object' ? (message.args[0] as { id?: unknown }).id : undefined)
        : message.args[0];
      const declared = typeof panelId === 'string' && this.options.manifest.contributions.some(item => item.type === 'panel' && item.id === panelId);
      if (!declared) {
        this.worker.postMessage({ type: 'response', id: message.id, ok: false, error: `Panel contribution not declared: ${String(panelId ?? '')}` } satisfies ResponseMessage);
        return;
      }
    }
    const permission = this.permissionFor(message.method);
    if (permission && !this.options.manifest.permissions.includes(permission)) {
      this.worker.postMessage({ type: 'response', id: message.id, ok: false, error: `Permission not declared: ${permission}` } satisfies ResponseMessage);
      return;
    }
    if (permission && requiresPrompt(permission) && !this.approvedPermissions.has(permission)) {
      if (!(await this.options.confirmPermission(permission))) {
        this.worker.postMessage({ type: 'response', id: message.id, ok: false, error: `Permission denied: ${permission}` } satisfies ResponseMessage);
        return;
      }
      this.approvedPermissions.add(permission);
    }
    if (this.terminated) return;
    try {
      const value = await this.options.handleRequest(message.method, message.args);
      if (!this.terminated) this.worker.postMessage({ type: 'response', id: message.id, ok: true, value } satisfies ResponseMessage);
    } catch (error) {
      if (!this.terminated) this.worker.postMessage({ type: 'response', id: message.id, ok: false, error: error instanceof Error ? error.message : String(error) } satisfies ResponseMessage);
    }
  }

  private permissionFor(method: string): PluginPermission | undefined {
    if (method.startsWith('document.')) return method === 'document.update' ? 'document.write' : 'document.read';
    if (method.startsWith('filesystem.')) return method === 'filesystem.write' ? 'filesystem.write' : 'filesystem.read';
    if (method.startsWith('network.')) return 'network';
    if (method.startsWith('command.') || method.startsWith('commands.')) return 'commands';
    if (method.startsWith('settings.')) return 'settings';
    return undefined;
  }

  private request(method: string, args: unknown[]): Promise<unknown> {
    if (this.terminated) return Promise.reject(new Error('Plugin worker is not running.'));
    const id = crypto.randomUUID();
    this.worker.postMessage({ type: 'request', id, method, args } satisfies RequestMessage);
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

export type { MarkitPlugin, MarkitPluginContext };
