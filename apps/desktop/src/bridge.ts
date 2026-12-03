import { assetFolder, encodeImagePath } from './document-paths';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { extractHeadings } from '../../../packages/markdown/src/index';
import type { DirectoryEntry, DocumentSnapshot, FileRevision, ImageInput, OutlineEntry, RecoveryDocument } from './contracts';

export const isTauriRuntime = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export async function openExternalUrl(value: string): Promise<void> {
  const url = new URL(value);
  if (!['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol)) throw new Error('Unsupported link protocol.');
  if (isTauriRuntime) await openUrl(url.href);
  else window.open(url.href, '_blank', 'noopener,noreferrer');
}

function fallback<T>(value: T): Promise<T> {
  return Promise.resolve(value);
}

export async function readDocument(path: string): Promise<DocumentSnapshot> {
  if (!isTauriRuntime) {
    return fallback({
      id: crypto.randomUUID(), path, title: path.split(/[\\/]/).at(-1) || 'Untitled.md',
      source: '# Markit\n\nOpen this document in the desktop build to edit it.',
      savedSource: '# Markit\n\nOpen this document in the desktop build to edit it.', dirty: false,
      revision: null, bom: false, lineEnding: 'LF', mode: 'live', selection: { anchor: 0, head: 0 }, scrollTop: 0,
    });
  }
  return invoke<DocumentSnapshot>('read_document', { path });
}

export async function saveDocument(path: string, source: string, expected: FileRevision | null, bom: boolean, lineEnding: 'LF' | 'CRLF'): Promise<FileRevision> {
  if (!isTauriRuntime) return fallback({ hash: '', size: new TextEncoder().encode(source).byteLength, modifiedMs: Date.now() });
  return invoke<FileRevision>('save_document', { path, source, expected, bom, lineEnding });
}

export async function fileRevision(path: string, expected?: FileRevision | null): Promise<FileRevision> {
  if (!isTauriRuntime) return fallback({ hash: '', size: 0, modifiedMs: 0 });
  return invoke<FileRevision>('get_file_revision', { path, expected: expected ?? null });
}

export async function readRecovery(): Promise<RecoveryDocument[]> {
  if (!isTauriRuntime) return fallback([]);
  return invoke<RecoveryDocument[]>('read_recovery');
}

export async function writeRecovery(documents: DocumentSnapshot[]): Promise<void> {
  if (!isTauriRuntime) return;
  const records: RecoveryDocument[] = documents.map(({ externalChange: _externalChange, ...document }) => document);
  await invoke('write_recovery', { documents: records });
}

export async function clearRecovery(): Promise<void> {
  if (!isTauriRuntime) return;
  await invoke('clear_recovery');
}

export async function exportHtml(path: string, html: string): Promise<void> {
  if (!isTauriRuntime) {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = path.split(/[\\/]/).at(-1) || 'Markit-export.html';
    anchor.click();
    URL.revokeObjectURL(url);
    return;
  }
  await invoke('export_html', { path, html });
}

export async function exportPng(path: string, bytes: Uint8Array): Promise<void> {
  if (!isTauriRuntime) {
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const url = URL.createObjectURL(new Blob([buffer], { type: 'image/png' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = path.split(/[\\/]/).at(-1) || 'Markit-export.png';
    anchor.click();
    URL.revokeObjectURL(url);
    return;
  }
  await invoke('export_png', bytes, { headers: { 'x-markit-path': encodeURIComponent(path) } });
}

export async function registerAsset(documentPath: string, relativePath: string, roots: string[] = []): Promise<string> {
  if (!isTauriRuntime) return relativePath;
  const url = await invoke<string>('register_asset', { documentPath, relativePath, roots });
  return url.startsWith('markit-asset://localhost/') ? convertFileSrc(url.slice('markit-asset://localhost/'.length), 'markit-asset') : url;
}

export async function listDirectory(path: string): Promise<DirectoryEntry[]> {
  if (!isTauriRuntime) return fallback([]);
  return invoke<DirectoryEntry[]>('list_directory', { path });
}

export async function outline(source: string): Promise<OutlineEntry[]> {
  return fallback(extractHeadings(source));
}

export async function importImages(documentPath: string, inputs: ImageInput[], folder = assetFolder(documentPath)): Promise<string[]> {
  if (!isTauriRuntime) return fallback(inputs.map(input => `${folder}/${input.name}`));
  return (await invoke<string[]>('import_images', { documentPath, folder, inputs })).map(encodeImagePath);
}

export async function readPluginPackage(path: string): Promise<Uint8Array> {
  if (!isTauriRuntime) throw new Error('Plugin package reading is only available in the desktop build.');
  const payload = await invoke<ArrayBuffer | Uint8Array | number[]>('read_plugin_package', { path });
  return payload instanceof Uint8Array ? payload : new Uint8Array(payload);
}

export function parseOutline(source: string): OutlineEntry[] {
  return extractHeadings(source);
}

export interface AssetFile { relativePath: string; bytes: number[] }
export interface ImageData { name: string; bytes: number[]; mime: string }
export async function readImage(documentPath: string, relativePath: string, roots: string[]): Promise<ImageData> {
  return invoke<ImageData>('read_image', { documentPath, relativePath, roots });
}
export async function saveDocumentCopy(path: string, source: string, assets: AssetFile[], expected: FileRevision | null, bom: boolean, lineEnding: 'LF' | 'CRLF'): Promise<FileRevision> {
  return invoke<FileRevision>('save_document_copy', { path, source, assets, expected, bom, lineEnding });
}
export async function exportZip(path: string, bytes: Uint8Array): Promise<void> {
  await invoke('export_zip', bytes, { headers: { 'x-markit-path': encodeURIComponent(path) } });
}
export async function openResource(path: string): Promise<void> {
  await invoke('open_resource', { path });
}

export async function optionalFileRevision(path: string): Promise<FileRevision | null> {
  return invoke<FileRevision | null>('optional_file_revision', { path });
}

export async function takeOpenPaths(): Promise<string[]> {
  return (await invoke<string[]>('take_open_paths')) || [];
}
