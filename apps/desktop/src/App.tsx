import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { listen } from '@tauri-apps/api/event';
import { open, save as saveFile } from '@tauri-apps/plugin-dialog';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Code2, Download, FileText, FolderOpen, ImageDown, ImagePlus, Info, PanelLeft, Play, Plus, Printer, Puzzle, RotateCcw, Save, Settings2, X } from 'lucide-react';
import { CommandMenu, type MenuCommand } from './CommandMenu';
import { basename, dirname, joinPath, isDocument, isImage, relativePath, encodeImagePath } from './document-paths';
import { prepareDocumentCopy, embedDocumentImages } from './document-resources';
import { clearRecovery, exportHtml as writeHtml, exportPng as writePng, fileRevision, importImages as writeImages, isTauriRuntime, listDirectory, readDocument, readRecovery, saveDocument, saveDocumentCopy, optionalFileRevision, registerAsset, readImage, exportZip, openResource, takeOpenPaths, writeRecovery } from './bridge';
import type { DirectoryEntry, DocumentSnapshot, ImageInput, Locale, OutlineEntry } from './contracts';
import { message } from './i18n';
import type { SourceEditorHandle } from './CodeMirrorEditor';
import { countMarkdownWords } from '../../../packages/markdown/src/statistics';
import { extractHeadings, renderHtmlDocument } from '../../../packages/markdown/src/index';
import { patchSource, replaceText } from '../../../packages/editor/src/source-map';
import { version as appVersion } from '../../../package.json';
import {
  clampSidebarWidth,
  FONT_STACKS,
  SIDEBAR_DEFAULT_WIDTH,
  titleFor,
  type EditorFont,
  type ImagePreviewState,
  type PendingCloseState,
  type SidebarTab,
  type Theme,
} from './types';
import { useWindowLifecycle } from './hooks/useWindowLifecycle';
import { usePluginManager } from './hooks/usePluginManager';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { StatusBar } from './components/StatusBar';
import { SettingsModal } from './components/SettingsModal';
import { AboutModal, CloseConfirmModal, ErrorToast, ImagePreviewModal, LinkEditorModal } from './components/Dialogs';

const CodeMirrorEditor = lazy(() => import('./CodeMirrorEditor').then(module => ({ default: module.CodeMirrorEditor })));
const PngExportRenderer = lazy(() => import('./components/PngExportRenderer').then(module => ({ default: module.PngExportRenderer })));

const LARGE_DOC_THRESHOLD = 8000;

function useDebouncedValue<T>(value: T, delayMs: number, immediate: boolean): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    if (immediate) return;
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs, immediate]);
  return immediate ? value : debounced;
}

export default function App() {
  const [locale, setLocale] = useState<Locale>(() => (localStorage.getItem('markit.locale') as Locale) || 'zh-CN');
  const [theme, setTheme] = useState<Theme>(() => {
    const stored = localStorage.getItem('markit.theme');
    return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system';
  });
  const [editorFont, setEditorFont] = useState<EditorFont>(() => {
    const stored = localStorage.getItem('markit.editorFont');
    return stored && stored in FONT_STACKS ? stored as EditorFont : 'system';
  });
  const [editorFontSize, setEditorFontSize] = useState(() => {
    const stored = Number(localStorage.getItem('markit.editorFontSize'));
    return Number.isFinite(stored) ? Math.min(24, Math.max(12, stored)) : 16;
  });
  const [editorWidth, setEditorWidth] = useState(() => {
    const storedValue = localStorage.getItem('markit.editorWidth');
    const stored = storedValue === null ? Number.NaN : Number(storedValue);
    return Number.isFinite(stored) ? Math.min(1600, Math.max(720, stored)) : 1120;
  });
  const [copyMarkdown, setCopyMarkdown] = useState(() => localStorage.getItem('markit.copyMarkdown') === 'true');
  const [sidebar, setSidebar] = useState<SidebarTab>('files');
  const [documents, setDocumentState] = useState<DocumentSnapshot[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeHeadingIndex, setActiveHeadingIndex] = useState(-1);
  const [projectRoot, setProjectRoot] = useState<string | null>(() => localStorage.getItem('markit.projectRoot'));
  const [selectedDirectory, setSelectedDirectory] = useState<string | null>(projectRoot);
  const [fileRefresh, setFileRefresh] = useState(0);
  const [imagePreview, setImagePreview] = useState<ImagePreviewState | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const [imageGrants, setImageGrants] = useState<Record<string, string[]>>(() => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem('markit.imageGrants') || '{}');
      return value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).filter(([, roots]) => Array.isArray(roots) && roots.every(root => typeof root === 'string')))
        : {};
    } catch {
      return {};
    }
  });

  const resourceOperations = useRef(new Set<string>());
  const saveOperations = useRef(new Map<string, Promise<boolean>>());
  const preferredDirectories = useRef(new Map<string, string>());
  const commandsRef = useRef({ open: () => {}, project: () => {}, saveAs: () => {}, newDocument: () => {}, print: () => {}, find: (_replace?: boolean) => {} });
  const searchInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [searchIndex, setSearchIndex] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [pendingClose, setPendingClose] = useState<PendingCloseState | null>(null);
  const [linkEditor, setLinkEditor] = useState<{ href: string } | null>(null);
  const [linkEditorValue, setLinkEditorValue] = useState('');
  const linkEditorOpenRef = useRef(false);
  const linkEditorResolverRef = useRef<((value: string | null) => void) | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const stored = Number(localStorage.getItem('markit.sidebarWidth'));
    return Number.isFinite(stored) ? clampSidebarWidth(stored) : SIDEBAR_DEFAULT_WIDTH;
  });
  const [sidebarResizing, setSidebarResizing] = useState(false);
  const sidebarResizeRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const editorRef = useRef<SourceEditorHandle>(null);
  const editorScrollRef = useRef<HTMLDivElement>(null);
  const documentsRef = useRef<DocumentSnapshot[]>([]);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const pluginInputRef = useRef<HTMLInputElement>(null);
  const activeIdRef = useRef<string | null>(null);
  const saveRef = useRef<() => Promise<void>>(async () => undefined);
  const [errorMessage, setErrorMessage] = useState('');
  const [printRestoreMode, setPrintRestoreMode] = useState<'source' | 'live' | null>(null);
  const [pngExporting, setPngExporting] = useState(false);
  const [pngSource, setPngSource] = useState<string | null>(null);
  const errorTimerRef = useRef<number | null>(null);
  const [recoveryLoaded, setRecoveryLoaded] = useState(!isTauriRuntime);

  function setDocuments(update: DocumentSnapshot[] | ((current: DocumentSnapshot[]) => DocumentSnapshot[])) {
    const next = typeof update === 'function' ? update(documentsRef.current) : update;
    documentsRef.current = next;
    setDocumentState(next);
  }

  const active = documents.find(document => document.id === activeId) || null;
  const activeSource = active?.source || '';
  const isSmallDoc = activeSource.length <= LARGE_DOC_THRESHOLD;
  const analysisSource = useDebouncedValue(activeSource, 150, isSmallDoc);
  const words = useMemo(() => countMarkdownWords(analysisSource), [analysisSource]);
  const headings = useMemo<OutlineEntry[]>(() => (active ? extractHeadings(analysisSource) : []), [active?.id, analysisSource]);
  const openDocumentIds = useMemo(() => documents.map(document => document.id), [documents]);
  const activeGrantKey = active ? (active.path || active.id) : null;
  const activeAssetRoots = useMemo(
    () => (activeGrantKey ? [...(projectRoot ? [projectRoot] : []), ...(imageGrants[activeGrantKey] || [])] : []),
    [projectRoot, imageGrants, activeGrantKey],
  );

  const t = (key: Parameters<typeof message>[1]) => message(locale, key);

  function reportError(error: unknown) {
    const text = error instanceof Error ? error.message : String(error);
    setErrorMessage(text);
    if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current);
    errorTimerRef.current = window.setTimeout(() => {
      errorTimerRef.current = null;
      setErrorMessage('');
    }, 7000);
  }

  function dismissError() {
    if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current);
    errorTimerRef.current = null;
    setErrorMessage('');
  }

  const { minimizeWindow, toggleMaximizeWindow, closeWindow } = useWindowLifecycle({
    locale,
    documentsRef,
    resourceOperations,
    saveOperations,
    onPendingClose: setPendingClose,
    onError: reportError,
  });

  const pluginManager = usePluginManager({
    locale,
    documentsRef,
    activeIdRef,
    pluginInputRef,
    setDocuments,
  });

  function requestLinkEditor(href: string): Promise<string | null> {
    setLinkEditorValue(href || 'https://');
    setLinkEditor({ href });
    linkEditorOpenRef.current = true;
    return new Promise(resolve => { linkEditorResolverRef.current = resolve; });
  }

  function resolveLinkEditor(value: string | null) {
    const resolve = linkEditorResolverRef.current;
    linkEditorResolverRef.current = null;
    linkEditorOpenRef.current = false;
    setLinkEditor(null);
    if (resolve) resolve(value);
  }

  useEffect(() => {
    if (!recoveryLoaded) return;
    const onOpen = (event: Event) => {
      const path = (event as CustomEvent<string>).detail;
      if (path) void openPath(path);
    };
    window.addEventListener('markit:open-path', onOpen);
    let unlisten: (() => void) | undefined;
    let disposed = false;
    const drain = async () => {
      for (const path of await takeOpenPaths()) {
        if (!disposed) await openPath(path);
      }
    };
    if (isTauriRuntime) {
      void listen<string>('open-file', () => { void drain().catch(reportError); }).then(value => {
        if (disposed) { value(); return; }
        unlisten = value;
        return drain();
      }).catch(reportError);
    }
    return () => {
      disposed = true;
      window.removeEventListener('markit:open-path', onOpen);
      unlisten?.();
    };
  }, [recoveryLoaded]);

  const headingsRef = useRef<OutlineEntry[]>(headings);
  headingsRef.current = headings;

  useEffect(() => {
    const container = editorScrollRef.current;
    if (!container || !active || active.mode !== 'live' || !headings.length) {
      setActiveHeadingIndex(prev => (prev === -1 ? prev : -1));
      return;
    }
    let frame = 0;
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const list = headingsRef.current;
        if (!list.length) return;
        const boundaryY = container.getBoundingClientRect().top + 96;
        const offset = editorRef.current?.getOffsetAtTop(boundaryY);
        if (offset === null || offset === undefined) return;
        let current = 0;
        for (let index = 0; index < list.length; index += 1) {
          if (list[index].offset <= offset) current = index;
          else break;
        }
        setActiveHeadingIndex(prev => (prev === current ? prev : current));
      });
    };
    container.addEventListener('scroll', sync, { passive: true });
    sync();
    const timer = window.setTimeout(sync, 80);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      container.removeEventListener('scroll', sync);
    };
  }, [active?.id, active?.mode, headings.length]);

  useEffect(() => {
    if (!isTauriRuntime) return;
    let cancelled = false;
    void readRecovery().then(records => {
      if (cancelled) return;
      if (records.length && window.confirm(t('recoveryFound'))) {
        setDocuments(records);
        setActiveId(records[0].id);
      } else if (records.length) {
        void clearRecovery();
      }
      setRecoveryLoaded(true);
    }).catch(() => setRecoveryLoaded(true));
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!recoveryLoaded) return;
    const recoverable = documents.filter(document => document.dirty || (!document.path && document.source !== document.savedSource));
    const timer = window.setTimeout(() => {
      if (recoverable.length) void writeRecovery(recoverable).catch(() => undefined);
      else void clearRecovery().catch(() => undefined);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [documents, recoveryLoaded]);

  useEffect(() => {
    if (!isTauriRuntime || !active?.path || !active.revision) return;
    const documentId = active.id;
    const path = active.path;
    const expected = active.revision;
    let cancelled = false;
    const check = async () => {
      if (document.hidden) return;
      try {
        const current = await fileRevision(path, expected);
        if (cancelled) return;
        const changed = current.hash !== expected.hash || current.size !== expected.size || current.modifiedMs !== expected.modifiedMs;
        const existing = documentsRef.current.find(item => item.id === documentId);
        if (!existing || Boolean(existing.externalChange) === changed) return;
        setDocuments(currentDocs => currentDocs.map(item => item.id === documentId ? { ...item, externalChange: changed } : item));
      } catch {
        // A deleted or temporarily inaccessible file is reported when saving.
      }
    };
    void check();
    const onVisible = () => { if (!document.hidden) void check(); };
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(() => { void check(); }, 2500);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, [active?.id, active?.path, active?.revision?.hash, active?.revision?.size, active?.revision?.modifiedMs]);

  useEffect(() => { localStorage.setItem('markit.locale', locale); document.documentElement.lang = locale; }, [locale]);
  useEffect(() => { localStorage.setItem('markit.theme', theme); }, [theme]);
  useEffect(() => { localStorage.setItem('markit.copyMarkdown', String(copyMarkdown)); }, [copyMarkdown]);
  useEffect(() => {
    localStorage.setItem('markit.editorFont', editorFont);
    localStorage.setItem('markit.editorFontSize', String(editorFontSize));
    document.documentElement.style.setProperty('--editor-font-family', FONT_STACKS[editorFont]);
    document.documentElement.style.setProperty('--editor-font-size', `${editorFontSize}px`);
  }, [editorFont, editorFontSize]);
  useEffect(() => {
    localStorage.setItem('markit.editorWidth', String(editorWidth));
    document.documentElement.style.setProperty('--editor-width', `${editorWidth}px`);
  }, [editorWidth]);
  useEffect(() => { localStorage.setItem('markit.sidebarWidth', String(sidebarWidth)); }, [sidebarWidth]);

  useEffect(() => {
    if (!printRestoreMode || !active || active.mode !== 'live') return;
    const print = window.setTimeout(() => window.print(), 120);
    const restore = () => {
      setDocuments(current => current.map(item => item.id === active.id ? { ...item, mode: printRestoreMode } : item));
      setPrintRestoreMode(null);
    };
    window.addEventListener('afterprint', restore, { once: true });
    return () => {
      window.clearTimeout(print);
      window.removeEventListener('afterprint', restore);
    };
  }, [active?.id, active?.mode, printRestoreMode]);

  useEffect(() => () => {
    if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (pendingClose) { setPendingClose(null); return; }
        if (linkEditorOpenRef.current) { resolveLinkEditor(null); return; }
        setMenuOpen(false);
        setImagePreview(null);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && ['n', 'o', 's', 'p', 'j', 'f', 'h'].includes(event.key.toLowerCase())) setMenuOpen(false);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && !event.shiftKey) { event.preventDefault(); commandsRef.current.find(false); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'h' && !event.shiftKey) { event.preventDefault(); commandsRef.current.find(true); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n' && !event.shiftKey) { event.preventDefault(); commandsRef.current.newDocument(); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') { event.preventDefault(); commandsRef.current.print(); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (event.shiftKey) commandsRef.current.saveAs(); else void saveRef.current();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') { event.preventDefault(); if (event.shiftKey) commandsRef.current.project(); else commandsRef.current.open(); return; }
      if ((event.ctrlKey || event.metaKey) && event.key === 'j') {
        event.preventDefault();
        setFocusMode(current => !current);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingClose]);

  useEffect(() => {
    if (projectRoot) localStorage.setItem('markit.projectRoot', projectRoot);
    else localStorage.removeItem('markit.projectRoot');
  }, [projectRoot]);
  useEffect(() => { localStorage.setItem('markit.imageGrants', JSON.stringify(imageGrants)); }, [imageGrants]);
  useEffect(() => {
    const refresh = () => setFileRefresh(value => value + 1);
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);
  useEffect(() => { activeIdRef.current = activeId; }, [activeId]);

  async function openPath(path: string) {
    try {
      const existing = documentsRef.current.find(item => item.path === path);
      if (existing) { setActiveId(existing.id); return; }
      const document = await readDocument(path);
      const duplicate = documentsRef.current.find(item => item.path === document.path);
      if (!duplicate) setDocuments(current => [...current, document]);
      setActiveId(duplicate?.id || document.id);
    } catch (error) { reportError(error); }
  }

  async function chooseDocument() {
    try {
      const selection = await open({ multiple: false, directory: false, filters: [{ name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkd', 'txt'] }] });
      if (typeof selection === 'string') await openPath(selection);
    } catch (error) { reportError(error); }
  }

  async function chooseWorkspace() {
    try {
      const selection = await open({ multiple: false, directory: true });
      if (typeof selection !== 'string') return;
      await listDirectory(selection);
      setProjectRoot(selection);
      setSelectedDirectory(selection);
      setSidebar('files');
      setSidebarCollapsed(false);
    } catch (error) { reportError(error); }
  }

  function newDocument() {
    const document: DocumentSnapshot = {
      id: crypto.randomUUID(), path: null, title: t('untitled'), source: '# Untitled\n\n', savedSource: '# Untitled\n\n',
      dirty: false, revision: null, bom: false, lineEnding: 'LF', mode: 'live', selection: { anchor: 0, head: 0 }, scrollTop: 0,
    };
    const directory = selectedDirectory || projectRoot;
    if (directory) preferredDirectories.current.set(document.id, directory);
    setDocuments(current => [...current, document]);
    setActiveId(document.id);
  }

  async function save() {
    if (!active || resourceOperations.current.has(active.id)) return;
    await saveDocumentById(active.id);
  }

  function rootsFor(document: DocumentSnapshot): string[] {
    return [...(projectRoot ? [projectRoot] : []), ...(imageGrants[document.path || document.id] || [])];
  }

  function saveDocumentById(id: string, forImages = false): Promise<boolean> {
    const pending = saveOperations.current.get(id);
    if (pending) return pending;
    const operation = performSave(id, forImages).finally(() => saveOperations.current.delete(id));
    saveOperations.current.set(id, operation);
    return operation;
  }

  async function performSave(id: string, forImages: boolean): Promise<boolean> {
    let snapshot = documentsRef.current.find(item => item.id === id);
    if (!snapshot) return false;
    try {
      let path = snapshot.path;
      if (!path) {
        const directory = preferredDirectories.current.get(id) || selectedDirectory || projectRoot || localStorage.getItem('markit.saveDirectory');
        const selected = await saveFile({ title: forImages ? t('saveForImages') : t('save'), defaultPath: directory ? joinPath(directory, 'Untitled.md') : 'Untitled.md', filters: [{ name: 'Markdown', extensions: ['md'] }] });
        if (typeof selected !== 'string') return false;
        path = selected;
        if (documentsRef.current.some(item => item.id !== id && item.path === path)) throw new Error('This path is already open in another tab.');
      }
      snapshot = documentsRef.current.find(item => item.id === id);
      if (!snapshot) return false;
      const revision = await saveDocument(path, snapshot.source, snapshot.path ? snapshot.revision : null, snapshot.bom, snapshot.lineEnding);
      const savedSource = snapshot.source;
      const changedDuringSave = documentsRef.current.find(item => item.id === id)?.source !== savedSource;
      setDocuments(current => current.map(item => item.id === id ? { ...item, path, title: titleFor(path, locale), savedSource, dirty: item.source !== savedSource, revision, externalChange: false } : item));
      localStorage.setItem('markit.saveDirectory', dirname(path));
      setFileRefresh(value => value + 1);
      return !changedDuringSave;
    } catch (error) { reportError(error); return false; }
  }

  async function saveAs() {
    const initial = documentsRef.current.find(item => item.id === activeIdRef.current);
    if (!initial || resourceOperations.current.has(initial.id) || saveOperations.current.has(initial.id)) return;
    const id = initial.id;
    resourceOperations.current.add(id);
    try {
      const path = await saveFile({ title: t('saveAs'), defaultPath: initial.path || 'Untitled.md', filters: [{ name: 'Markdown', extensions: ['md'] }] });
      if (typeof path !== 'string') return;
      const snapshot = documentsRef.current.find(item => item.id === id);
      if (!snapshot) return;
      if (path === snapshot.path) { await saveDocumentById(snapshot.id); return; }
      if (documentsRef.current.some(item => item.id !== snapshot.id && item.path === path)) throw new Error('This path is already open in another tab.');
      const expected = await optionalFileRevision(path);
      const copy = await prepareDocumentCopy(snapshot.source, snapshot.path, path, rootsFor(snapshot));
      const revision = await saveDocumentCopy(path, copy.source, copy.assets, expected, snapshot.bom, snapshot.lineEnding);
      const current = documentsRef.current.find(item => item.id === snapshot.id);
      if (current?.source !== snapshot.source) {
        reportError('A copy was saved. The original tab stays open because it was edited during Save as.');
      } else {
        setDocuments(currentDocs => currentDocs.map(item => item.id === snapshot.id ? { ...item, path, title: titleFor(path, locale), source: copy.source, savedSource: copy.source, dirty: false, revision, externalChange: false } : item));
      }
      localStorage.setItem('markit.saveDirectory', dirname(path));
      setFileRefresh(value => value + 1);
    } catch (error) { reportError(error); }
    finally { resourceOperations.current.delete(id); }
  }

  async function exportBundle() {
    if (!active) return;
    const snapshot = active;
    try {
      const name = basename(snapshot.path || 'Untitled.md').replace(/\.[^.]+$/, '');
      const path = await saveFile({ defaultPath: `${name}.zip`, filters: [{ name: 'ZIP', extensions: ['zip'] }] });
      if (typeof path !== 'string') return;
      const filename = basename(snapshot.path || 'Untitled.md');
      const copy = await prepareDocumentCopy(snapshot.source, snapshot.path, filename, rootsFor(snapshot));
      const source = (snapshot.bom ? '\uFEFF' : '') + (snapshot.lineEnding === 'CRLF' ? copy.source.replace(/\n/g, '\r\n') : copy.source);
      const { zipSync, strToU8 } = await import('fflate');
      const entries: Record<string, Uint8Array> = { [filename]: strToU8(source) };
      for (const asset of copy.assets) entries[asset.relativePath] = new Uint8Array(asset.bytes);
      await exportZip(path, zipSync(entries));
    } catch (error) { reportError(error); }
  }

  async function allowImageFolder() {
    if (!active) return;
    const key = active.path || active.id;
    try {
      const path = await open({ title: t('allowImageFolder'), directory: true, multiple: false });
      if (typeof path === 'string') setImageGrants(current => ({ ...current, [key]: [...new Set([...(current[key] || []), path])] }));
    } catch (error) { reportError(error); }
  }

  async function openEntry(entry: DirectoryEntry) {
    setSelectedDirectory(dirname(entry.path));
    if (isDocument(entry.name)) { await openPath(entry.path); return; }
    try {
      if (isImage(entry.name)) {
        const url = await registerAsset(entry.path, basename(entry.path), projectRoot ? [projectRoot] : []);
        setImagePreview({ path: entry.path, url });
      } else await openResource(entry.path);
    } catch (error) { reportError(error); }
  }

  function openSearch(focusReplace = false) {
    if (!active) return;
    setMenuOpen(false);
    setFocusMode(false);
    setSidebarCollapsed(false);
    setSidebar('search');
    const selected = editorRef.current?.getSelectedText().trim() || '';
    const hasQuery = Boolean((selected && !selected.includes('\n') && selected.length <= 120) || query.trim());
    if (selected && !selected.includes('\n') && selected.length <= 120) {
      setQuery(selected);
      setSearchIndex(0);
    }
    requestAnimationFrame(() => {
      const target = focusReplace && hasQuery ? replaceInputRef.current : searchInputRef.current;
      target?.focus();
      target?.select();
    });
  }

  commandsRef.current = { open: () => { void chooseDocument(); }, project: () => { void chooseWorkspace(); }, saveAs: () => { void saveAs(); }, newDocument, print: printDocument, find: openSearch };
  saveRef.current = save;

  async function reloadActiveDocument() {
    if (!active?.path || resourceOperations.current.has(active.id)) return;
    try {
      const fresh = await readDocument(active.path);
      setDocuments(current => current.map(item => item.id === active.id ? { ...fresh, id: item.id, mode: item.mode, externalChange: false } : item));
    } catch (error) { reportError(error); }
  }

  async function exportDocument() {
    if (!active) return;
    const defaultName = `${titleFor(active.path, locale).replace(/\.(md|markdown|mdown|mkd)$/i, '') || 'Markit-export'}.html`;
    try {
      const embedded = await embedDocumentImages(active.source, active.path, rootsFor(active));
      const html = renderHtmlDocument(embedded, titleFor(active.path, locale), pluginManager.citationMap);
      if (!isTauriRuntime) { await writeHtml(defaultName, html); return; }
      const selected = await saveFile({ defaultPath: defaultName, filters: [{ name: 'HTML', extensions: ['html', 'htm'] }] });
      if (typeof selected === 'string') await writeHtml(selected, html);
    } catch (error) { reportError(error); }
  }

  async function exportPngDocument() {
    if (!active || pngExporting || printRestoreMode) return;
    const defaultName = `${titleFor(active.path, locale).replace(/\.(md|markdown|mdown|mkd)$/i, '') || 'Markit-export'}.png`;
    try {
      const selected = await saveFile({ defaultPath: defaultName, filters: [{ name: 'PNG image', extensions: ['png'] }] });
      if (typeof selected !== 'string') return;
      setPngExporting(true);
      setPngSource(await embedDocumentImages(active.source, active.path, rootsFor(active)));
      let element: HTMLElement | null = null;
      for (let attempt = 0; attempt < 80 && !element; attempt += 1) {
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        element = document.querySelector<HTMLElement>('.png-export-render .pm-editor');
      }
      if (!element) throw new Error('The live document view is not ready for PNG export.');
      const width = Math.ceil(element.scrollWidth);
      const height = Math.ceil(element.scrollHeight);
      const maxPixels = 24_000_000;
      const naturalPixels = width * height;
      if (!width || !height || naturalPixels > maxPixels * 4) throw new Error('This document is too large to export as one PNG image.');
      const pixelRatio = Math.min(2, Math.max(0.5, Math.sqrt(maxPixels / Math.max(1, naturalPixels))));
      const { toPng } = await import('html-to-image');
      const dataUrl = await toPng(element, { backgroundColor: '#ffffff', cacheBust: true, pixelRatio });
      const bytes = new Uint8Array(await (await fetch(dataUrl)).arrayBuffer());
      await writePng(selected, bytes);
    } catch (error) {
      reportError(error);
    } finally {
      setPngExporting(false);
      setPngSource(null);
    }
  }

  function printDocument() {
    if (!active || printRestoreMode || pngExporting) return;
    setPrintRestoreMode(active.mode);
    if (active.mode !== 'live') {
      setDocuments(current => current.map(item => item.id === active.id ? { ...item, mode: 'live' } : item));
    }
  }

  function updateSource(source: string) {
    if (!active) return;
    setDocuments(current => current.map(item => item.id === active.id ? { ...item, source, dirty: source !== item.savedSource } : item));
  }

  function setActiveMode(mode: 'source' | 'live') {
    if (!active) return;
    setDocuments(current => current.map(item => item.id === active.id ? { ...item, mode } : item));
  }

  function jumpToHeading(item: OutlineEntry) {
    setActiveHeadingIndex(headings.indexOf(item));
    if (editorRef.current) {
      editorRef.current.focus();
      editorRef.current.setSelection(item.offset);
    }
  }

  function jumpToSearch(offset: number, index: number) {
    setSearchIndex(index);
    if (editorRef.current) {
      editorRef.current.focus();
      editorRef.current.setSelection(offset);
    }
  }

  function updateDocumentSource(id: string, source: string) {
    setDocuments(current => current.map(item => item.id === id ? { ...item, source, dirty: source !== item.savedSource } : item));
  }

  async function insertImages(files: File[], existingPath?: string) {
    const target = documentsRef.current.find(item => item.id === activeIdRef.current);
    if (!target || (!files.length && !existingPath) || resourceOperations.current.has(target.id)) return;
    const insertion = editorRef.current?.captureInsertion();
    resourceOperations.current.add(target.id);
    try {
      if (!target.path) {
        await saveDocumentById(target.id, true);
        if (!documentsRef.current.find(item => item.id === target.id)?.path) return;
      }
      const snapshot = documentsRef.current.find(item => item.id === target.id);
      if (!snapshot?.path) return;
      let destinations: string[];
      if (existingPath) {
        try {
          const relative = relativePath(snapshot.path, existingPath);
          const folder = dirname(existingPath);
          await registerAsset(snapshot.path, relative, [...rootsFor(snapshot), folder]);
          setImageGrants(current => ({ ...current, [snapshot.path!]: [...new Set([...(current[snapshot.path!] || []), folder])] }));
          destinations = [encodeImagePath(relative)];
        } catch {
          const image = await readImage(existingPath, basename(existingPath), [dirname(existingPath)]);
          destinations = await writeImages(snapshot.path, [{ name: image.name, bytes: image.bytes }]);
        }
      } else {
        if (files.length > 100 || files.reduce((total, file) => total + file.size, 0) > 256 * 1024 * 1024 || files.some(file => file.size > 64 * 1024 * 1024)) {
          throw new Error('Images are limited to 64 MiB each, 100 files and 256 MiB per batch.');
        }
        const inputs: ImageInput[] = await Promise.all(files.map(async file => ({ name: file.name, bytes: [...new Uint8Array(await file.arrayBuffer())] })));
        destinations = await writeImages(snapshot.path, inputs);
      }
      const markdown = destinations.map(destination => `![](<${destination}>)`).join('\n');
      if (insertion) insertion.insert(markdown);
      else {
        const latest = documentsRef.current.find(item => item.id === target.id);
        if (latest) updateDocumentSource(target.id, `${latest.source}\n${markdown}\n`);
      }
      setFileRefresh(value => value + 1);
    } catch (error) { reportError(error); }
    finally { insertion?.cancel(); resourceOperations.current.delete(target.id); }
  }

  const searchResults = useMemo(() => {
    const needle = query.trim();
    if (!active || !needle) return [] as { offset: number; text: string }[];
    const source = active.source;
    const lowerSource = source.toLocaleLowerCase();
    const lowerNeedle = needle.toLocaleLowerCase();
    const results: { offset: number; text: string }[] = [];
    let offset = lowerSource.indexOf(lowerNeedle);
    while (offset >= 0 && results.length < 100) {
      const lineStart = source.lastIndexOf('\n', offset - 1) + 1;
      const lineEnd = source.indexOf('\n', offset);
      const line = source.slice(lineStart, lineEnd < 0 ? source.length : lineEnd).trim();
      results.push({ offset, text: line || needle });
      offset = lowerSource.indexOf(lowerNeedle, offset + Math.max(1, lowerNeedle.length));
    }
    return results;
  }, [active?.id, active?.source, query]);

  function replaceCurrent() {
    if (!active || !query.trim()) return;
    const result = searchResults[searchIndex] || searchResults[0];
    updateSource(result ? patchSource(active.source, result.offset, result.offset + query.trim().length, replacement) : active.source);
  }

  function replaceAll() {
    if (!active || !query.trim()) return;
    updateSource(replaceText(active.source, query, replacement, true));
  }

  const finishCloseDocument = (id: string) => {
    if (activeId === id) {
      const index = documents.findIndex(item => item.id === id);
      const next = documents[index + 1] || documents[index - 1] || null;
      setActiveId(next?.id || null);
    }
    setDocuments(current => current.filter(item => item.id !== id));
  };

  const requestCloseDocument = (id: string) => {
    if (resourceOperations.current.has(id) || saveOperations.current.has(id)) { reportError(t('resourceBusy')); return; }
    const document = documents.find(item => item.id === id);
    if (!document) return;
    if (document.dirty) {
      setPendingClose({ id, title: titleFor(document.path, locale) });
      return;
    }
    finishCloseDocument(id);
  };

  async function saveAndCloseDocument() {
    if (!pendingClose) return;
    if (pendingClose.windowClose) {
      for (const document of documentsRef.current.filter(item => item.dirty)) {
        if (!await saveDocumentById(document.id)) return;
      }
      setPendingClose(null);
      if (isTauriRuntime) {
        await clearRecovery().catch(() => undefined);
        void getCurrentWindow().destroy().catch(reportError);
      }
      return;
    }
    const id = pendingClose.id;
    if (!await saveDocumentById(id)) return;
    setPendingClose(null);
    finishCloseDocument(id);
  }

  async function discardAndCloseDocument() {
    if (!pendingClose) return;
    if (pendingClose.windowClose) {
      setPendingClose(null);
      if (isTauriRuntime) {
        await clearRecovery().catch(() => undefined);
        void getCurrentWindow().destroy().catch(reportError);
      }
      return;
    }
    const id = pendingClose.id;
    setPendingClose(null);
    finishCloseDocument(id);
  }

  const toggleSidebar = () => {
    if (focusMode) {
      setFocusMode(false);
      setSidebarCollapsed(false);
      return;
    }
    setSidebarCollapsed(current => !current);
  };

  const beginSidebarResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (sidebarCollapsed || focusMode || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    sidebarResizeRef.current = { startX: event.clientX, startWidth: sidebarWidth };
    setSidebarResizing(true);
  };

  const resizeSidebar = (event: ReactPointerEvent<HTMLDivElement>) => {
    const resize = sidebarResizeRef.current;
    if (!resize) return;
    setSidebarWidth(clampSidebarWidth(resize.startWidth + event.clientX - resize.startX));
  };

  const endSidebarResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!sidebarResizeRef.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    sidebarResizeRef.current = null;
    setSidebarResizing(false);
  };

  const adjustSidebarWidth = (delta: number) => setSidebarWidth(current => clampSidebarWidth(current + delta));
  const sidebarIsVisible = !focusMode && !sidebarCollapsed;

  const menuGroups: MenuCommand[][] = [
    [
      { id: 'new', label: t('newDocument'), icon: <Plus size={16} />, shortcut: 'Ctrl+N', run: newDocument },
      { id: 'open', label: t('openFile'), icon: <FileText size={16} />, shortcut: 'Ctrl+O', run: () => { void chooseDocument(); } },
      { id: 'project', label: t('openProject'), icon: <FolderOpen size={16} />, shortcut: 'Ctrl+Shift+O', run: () => { void chooseWorkspace(); } },
      ...(projectRoot ? [{ id: 'close-project', label: t('closeProject'), icon: <X size={16} />, run: () => { setProjectRoot(null); setSelectedDirectory(null); } }] : []),
    ],
    [
      { id: 'save', label: t('save'), icon: <Save size={16} />, shortcut: 'Ctrl+S', disabled: !active || (!!active.path && !active.dirty), run: () => { void save(); } },
      { id: 'save-as', label: t('saveAs'), icon: <Save size={16} />, shortcut: 'Ctrl+Shift+S', disabled: !active, run: () => { void saveAs(); } },
    ],
    [
      { id: 'copy-markdown', label: t('copyAsMarkdown'), icon: <Code2 size={16} />, shortcut: 'Ctrl+Shift+C', disabled: !active, run: () => editorRef.current?.copyAsMarkdown() },
      { id: 'image', label: `${t('image')}…`, icon: <ImagePlus size={16} />, disabled: !active, run: () => imageInputRef.current?.click() },
    ],
    [
      {
        id: 'export',
        label: t('exportMenu'),
        icon: <Download size={16} />,
        disabled: !active,
        children: [
          { id: 'html', label: t('htmlFile'), icon: <Code2 size={16} />, run: () => { void exportDocument(); } },
          { id: 'png', label: t('pngFile'), icon: <ImageDown size={16} />, disabled: pngExporting || !!printRestoreMode, run: () => { void exportPngDocument(); } },
          { id: 'zip', label: t('markdownBundle'), icon: <FileText size={16} />, run: () => { void exportBundle(); } },
        ],
      },
      { id: 'print', label: t('printMenu'), icon: <Printer size={16} />, shortcut: 'Ctrl+P', disabled: !active || !!printRestoreMode || pngExporting, run: printDocument },
    ],
    [
      {
        id: 'view',
        label: t('viewMenu'),
        icon: <PanelLeft size={16} />,
        children: [
          { id: 'sidebar', label: t('showSidebar'), checked: sidebarIsVisible, run: toggleSidebar },
          { id: 'focus', label: t('focusMode'), checked: focusMode, shortcut: 'Ctrl+J', run: () => setFocusMode(current => !current) },
        ],
      },
      { id: 'settings', label: `${t('settings')}…`, icon: <Settings2 size={16} />, run: () => setShowSettings(true) },
      { id: 'about', label: t('about'), icon: <Info size={16} />, run: () => setShowAbout(true) },
    ],
    ...(pluginManager.pluginCommands.some(command => command.visible !== false)
      ? [[{
        id: 'plugins',
        label: t('plugins'),
        icon: <Puzzle size={16} />,
        children: pluginManager.pluginCommands
          .filter(command => command.visible !== false)
          .map(command => ({
            id: `${command.pluginId}:${command.id}`,
            label: command.title,
            shortcut: command.shortcut,
            icon: <Play size={16} />,
            run: () => { void pluginManager.runPluginCommand(command); },
          })),
      }]]
      : []),
  ];

  return (
    <div
      className={`markit-app theme-${theme} ${focusMode ? 'focus-mode' : ''} ${sidebarCollapsed ? 'sidebar-collapsed' : ''} ${sidebarResizing ? 'sidebar-resizing' : ''}`}
      style={{ '--sidebar-width': `${sidebarWidth}px` } as CSSProperties}
    >
      <TitleBar
        locale={locale}
        active={active}
        menuOpen={menuOpen}
        menuTriggerRef={menuTriggerRef}
        onToggleMenu={() => setMenuOpen(current => !current)}
        onOpenMenu={() => setMenuOpen(true)}
        onMinimize={minimizeWindow}
        onToggleMaximize={() => void toggleMaximizeWindow()}
        onClose={closeWindow}
      />

      {menuOpen && (
        <CommandMenu
          groups={menuGroups}
          trigger={menuTriggerRef}
          label={t('menu')}
          closeLabel={t('closeMenu')}
          onClose={() => setMenuOpen(false)}
        />
      )}

      <div className="workspace">
        <Sidebar
          locale={locale}
          sidebar={sidebar}
          onSelectSidebar={setSidebar}
          sidebarWidth={sidebarWidth}
          onSetSidebarWidth={setSidebarWidth}
          onAdjustSidebarWidth={adjustSidebarWidth}
          onBeginResize={beginSidebarResize}
          onResize={resizeSidebar}
          onEndResize={endSidebarResize}
          projectRoot={projectRoot}
          documents={documents}
          activeId={activeId}
          fileRefresh={fileRefresh}
          onSelectDocument={setActiveId}
          onOpenEntry={entry => { void openEntry(entry); }}
          onOpenProject={() => { void chooseWorkspace(); }}
          onCloseProject={() => { setProjectRoot(null); setSelectedDirectory(null); }}
          onNewDocument={newDocument}
          onRefreshFiles={() => setFileRefresh(value => value + 1)}
          onSelectDirectory={setSelectedDirectory}
          headings={headings}
          activeHeadingIndex={activeHeadingIndex}
          onJumpToHeading={jumpToHeading}
          query={query}
          onQueryChange={value => { setQuery(value); setSearchIndex(0); }}
          replacement={replacement}
          onReplacementChange={setReplacement}
          searchInputRef={searchInputRef}
          replaceInputRef={replaceInputRef}
          searchIndex={searchIndex}
          searchResults={searchResults}
          onJumpToSearch={jumpToSearch}
          onReplaceCurrent={replaceCurrent}
          onReplaceAll={replaceAll}
          pluginPanels={pluginManager.pluginPanels}
          pluginCommands={pluginManager.pluginCommands}
          selectedPluginPanel={pluginManager.selectedPluginPanel}
          onSelectPluginPanel={pluginManager.setSelectedPluginPanel}
          onRunPluginCommand={(command, args) => { void pluginManager.runPluginCommand(command, args); }}
          onRunPanelAction={pluginManager.runPanelAction}
        />

        <main className="main-panel">
          <div className="document-tabs">
            <button className="new-tab" title={t('newDocument')} aria-label={t('newDocument')} onClick={newDocument}>
              <Plus size={16} />
            </button>
            {documents.map(document => (
              <button
                key={document.id}
                className={`document-tab ${document.id === activeId ? 'active' : ''}`}
                onClick={() => setActiveId(document.id)}
              >
                <FileText size={14} />
                <span>{titleFor(document.path, locale)}</span>
                {document.dirty && <i />}
                <span
                  className="tab-close"
                  role="button"
                  aria-label="Close"
                  onClick={event => { event.stopPropagation(); requestCloseDocument(document.id); }}
                >
                  <X size={13} />
                </span>
              </button>
            ))}
          </div>

          {active ? (
            <>
              <div className="editor-toolbar">
                <button className="toolbar-command" onClick={newDocument}><Plus size={15} />{t('newDocument')}</button>
                <button className="toolbar-command" onClick={() => void chooseDocument()}><FolderOpen size={15} />{t('open')}</button>
                <button className="toolbar-command" onClick={() => void save()} disabled={!!active.path && !active.dirty}><Save size={15} />{t('save')}</button>
                <button className="toolbar-command" onClick={() => void exportDocument()} title={t('exportHtml')}><Download size={15} />{t('exportHtml')}</button>
                <button className="toolbar-command" onClick={() => imageInputRef.current?.click()} title={t('image')}><ImagePlus size={15} />{t('image')}</button>
                <input
                  ref={imageInputRef}
                  hidden
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={event => { void insertImages(Array.from(event.target.files || [])); event.currentTarget.value = ''; }}
                />
                {pluginManager.pluginCommands.filter(command => command.visible !== false).map(command => (
                  <button
                    key={`${command.pluginId}:${command.id}`}
                    className="toolbar-command plugin-command"
                    title={command.shortcut ? `${command.title} (${command.shortcut})` : command.title}
                    onClick={() => void pluginManager.runPluginCommand(command)}
                  >
                    <Play size={14} />
                    <span>{command.title}</span>
                  </button>
                ))}
                <span className="toolbar-spacer" />
                <button className={`mode-switch ${active.mode === 'source' ? 'selected' : ''}`} onClick={() => setActiveMode('source')}>{t('source')}</button>
                <button className={`mode-switch ${active.mode === 'live' ? 'selected' : ''}`} onClick={() => setActiveMode('live')}>{t('live')}</button>
              </div>

              {active.externalChange && (
                <div className="external-change" role="alert">
                  <span>{t('externalChange')}</span>
                  <button className="secondary-command" onClick={() => void reloadActiveDocument()}>
                    <RotateCcw size={14} />{t('reload')}
                  </button>
                </div>
              )}

              {imageFailed && (
                <div className="image-notice" role="status">
                  <span>{t('imageUnavailable')}</span>
                  <button onClick={() => void allowImageFolder()}>{t('allowImageFolder')}</button>
                  <button onClick={() => setFileRefresh(value => value + 1)}>{t('retry')}</button>
                </div>
              )}

              <div ref={editorScrollRef} className={`editor-scroll ${active.mode === 'source' ? 'source-mode-scroll' : ''}`}>
                <div className={`editor-column ${active.mode === 'source' ? 'source-editor-column' : 'live-editor-column'}`}>
                  <Suspense fallback={<div className="editor-loading">Loading editor…</div>}>
                    <CodeMirrorEditor
                      ref={editorRef}
                      documentId={active.id}
                      openDocumentIds={openDocumentIds}
                      documentPath={active.path}
                      source={active.source}
                      mode={active.mode}
                      copyMarkdown={copyMarkdown}
                      onCopyError={() => reportError(t('copyFailed'))}
                      searchQuery={query}
                      onRequestLink={requestLinkEditor}
                      onChange={updateSource}
                      onDocumentChange={updateDocumentSource}
                      assetRoots={activeAssetRoots}
                      assetRefresh={fileRefresh}
                      onImageError={setImageFailed}
                      onImageFiles={files => { void insertImages(files); }}
                    />
                  </Suspense>
                </div>
              </div>
            </>
          ) : (
            <div className="empty-state">
              <div className="empty-icon"><PanelLeft size={25} /></div>
              <h1>{t('emptyTitle')}</h1>
              <p>{t('emptyBody')}</p>
              <button className="primary-command" onClick={newDocument}><Plus size={16} />{t('newDocument')}</button>
              <button className="secondary-command" onClick={() => void chooseDocument()}><FolderOpen size={16} />{t('open')}</button>
            </div>
          )}

          <StatusBar
            locale={locale}
            active={active}
            words={words}
            sidebarIsVisible={sidebarIsVisible}
            focusMode={focusMode}
            onToggleSidebar={toggleSidebar}
            onToggleFocus={() => setFocusMode(current => !current)}
            onChangeMode={setActiveMode}
          />
        </main>
      </div>

      {imagePreview && (
        <ImagePreviewModal
          locale={locale}
          preview={imagePreview}
          hasActive={Boolean(active)}
          onInsert={path => { void insertImages([], path); }}
          onClose={() => setImagePreview(null)}
        />
      )}

      {showSettings && (
        <SettingsModal
          locale={locale}
          onToggleLocale={() => setLocale(locale === 'zh-CN' ? 'en' : 'zh-CN')}
          theme={theme}
          onChangeTheme={setTheme}
          copyMarkdown={copyMarkdown}
          onChangeCopyMarkdown={setCopyMarkdown}
          editorFont={editorFont}
          onChangeEditorFont={setEditorFont}
          editorFontSize={editorFontSize}
          onChangeEditorFontSize={setEditorFontSize}
          editorWidth={editorWidth}
          onChangeEditorWidth={setEditorWidth}
          plugins={pluginManager.plugins}
          pluginError={pluginManager.pluginError}
          pluginInputRef={pluginInputRef}
          onChoosePlugin={() => void pluginManager.choosePlugin()}
          onInstallPluginBytes={bytes => { void pluginManager.installPlugin(bytes); }}
          onTogglePlugin={plugin => { void pluginManager.togglePlugin(plugin); }}
          onRemovePlugin={plugin => { void pluginManager.removePlugin(plugin); }}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showAbout && <AboutModal locale={locale} version={appVersion} onClose={() => setShowAbout(false)} />}

      {pngExporting && pngSource !== null && (
        <div className="png-export-render" aria-hidden="true">
          <Suspense fallback={null}>
            <PngExportRenderer source={pngSource} citationMap={pluginManager.citationMap} />
          </Suspense>
        </div>
      )}

      {pendingClose && (
        <CloseConfirmModal
          locale={locale}
          pendingClose={pendingClose}
          onDiscard={() => { void discardAndCloseDocument(); }}
          onCancel={() => setPendingClose(null)}
          onSaveAndClose={() => { void saveAndCloseDocument(); }}
        />
      )}

      {linkEditor && (
        <LinkEditorModal
          locale={locale}
          value={linkEditorValue}
          onChange={setLinkEditorValue}
          onResolve={resolveLinkEditor}
        />
      )}

      {errorMessage && <ErrorToast locale={locale} message={errorMessage} onDismiss={dismissError} />}
    </div>
  );
}
