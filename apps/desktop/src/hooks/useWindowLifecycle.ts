import { useEffect, useRef, type MutableRefObject } from 'react';
import { getCurrentWindow, PhysicalPosition, PhysicalSize } from '@tauri-apps/api/window';
import { isTauriRuntime } from '../bridge';
import type { DocumentSnapshot, Locale } from '../contracts';
import { message } from '../i18n';
import { titleFor, type PendingCloseState } from '../types';

const WINDOW_STATE_KEY = 'markit.windowState';
const WINDOW_MIN_WIDTH = 820;
const WINDOW_MIN_HEIGHT = 560;
const WINDOW_MAX_DIMENSION = 10000;
const WINDOW_MAX_POSITION = 100000;

interface WindowState {
  width: number;
  height: number;
  x: number;
  y: number;
  maximized: boolean;
}

function readWindowState(): WindowState | null {
  try {
    const value = JSON.parse(localStorage.getItem(WINDOW_STATE_KEY) || 'null') as Partial<WindowState> | null;
    if (!value || ![value.width, value.height, value.x, value.y].every(Number.isFinite)) return null;
    if (value.width! < WINDOW_MIN_WIDTH || value.height! < WINDOW_MIN_HEIGHT || value.width! > WINDOW_MAX_DIMENSION || value.height! > WINDOW_MAX_DIMENSION) return null;
    if (Math.abs(value.x!) > WINDOW_MAX_POSITION || Math.abs(value.y!) > WINDOW_MAX_POSITION) return null;
    return { width: Math.round(value.width!), height: Math.round(value.height!), x: Math.round(value.x!), y: Math.round(value.y!), maximized: value.maximized === true };
  } catch {
    return null;
  }
}

interface Options {
  locale: Locale;
  documentsRef: MutableRefObject<DocumentSnapshot[]>;
  resourceOperations: MutableRefObject<Set<string>>;
  saveOperations: MutableRefObject<Map<string, Promise<boolean>>>;
  onPendingClose(state: PendingCloseState): void;
  onError(error: unknown): void;
}

export function useWindowLifecycle({ locale, documentsRef, resourceOperations, saveOperations, onPendingClose, onError }: Options) {
  const localeRef = useRef(locale);
  const onPendingCloseRef = useRef(onPendingClose);
  const onErrorRef = useRef(onError);
  localeRef.current = locale;
  onPendingCloseRef.current = onPendingClose;
  onErrorRef.current = onError;

  useEffect(() => {
    if (!isTauriRuntime) return;
    const appWindow = getCurrentWindow();
    let restoring = true;
    let disposed = false;
    let persistTimer: number | null = null;
    let unlisten: (() => void) | undefined;
    let unlistenResize: (() => void) | undefined;
    let unlistenMove: (() => void) | undefined;

    const persist = async () => {
      if (restoring) return;
      try {
        const [size, position, maximized, fullscreen] = await Promise.all([
          appWindow.innerSize(),
          appWindow.outerPosition(),
          appWindow.isMaximized(),
          appWindow.isFullscreen(),
        ]);
        if (fullscreen) return;
        localStorage.setItem(WINDOW_STATE_KEY, JSON.stringify({
          width: size.width,
          height: size.height,
          x: position.x,
          y: position.y,
          maximized,
        } satisfies WindowState));
      } catch {
        // Window state persistence is best effort and must not affect editing.
      }
    };

    const schedulePersist = () => {
      if (restoring) return;
      if (persistTimer !== null) window.clearTimeout(persistTimer);
      persistTimer = window.setTimeout(() => { persistTimer = null; void persist(); }, 250);
    };

    const restore = async () => {
      const saved = readWindowState();
      if (saved) {
        try {
          if (!saved.maximized) {
            await appWindow.setSize(new PhysicalSize(saved.width, saved.height));
            await appWindow.setPosition(new PhysicalPosition(saved.x, saved.y));
          }
          if (saved.maximized) await appWindow.maximize();
        } catch {
          // Keep the configured default when the saved monitor is unavailable.
        }
      }
      restoring = false;
    };

    void appWindow.setDecorations(false).catch(() => undefined);
    void restore();
    void appWindow.onResized(schedulePersist).then(value => { if (disposed) value(); else unlistenResize = value; }).catch(() => undefined);
    void appWindow.onMoved(schedulePersist).then(value => { if (disposed) value(); else unlistenMove = value; }).catch(() => undefined);
    void appWindow.onCloseRequested(event => {
      if (resourceOperations.current.size || saveOperations.current.size) {
        event.preventDefault();
        onErrorRef.current(message(localeRef.current, 'resourceBusy'));
        return;
      }
      const dirty = documentsRef.current.find(document => document.dirty);
      if (!dirty) { void persist(); return; }
      event.preventDefault();
      onPendingCloseRef.current({ id: dirty.id, title: titleFor(dirty.path, localeRef.current), windowClose: true });
    }).then(value => { if (disposed) value(); else unlisten = value; }).catch(error => onErrorRef.current(error));

    return () => {
      disposed = true;
      if (persistTimer !== null) window.clearTimeout(persistTimer);
      unlisten?.();
      unlistenResize?.();
      unlistenMove?.();
    };
  }, []);

  const minimizeWindow = () => {
    if (isTauriRuntime) void getCurrentWindow().minimize().catch(() => undefined);
  };

  const toggleMaximizeWindow = async () => {
    if (!isTauriRuntime) return;
    const appWindow = getCurrentWindow();
    try {
      if (await appWindow.isMaximized()) await appWindow.unmaximize();
      else await appWindow.maximize();
    } catch {
      // Window controls are unavailable in browser preview.
    }
  };

  const closeWindow = () => {
    if (isTauriRuntime) void getCurrentWindow().close().catch(error => onErrorRef.current(error));
  };

  return { minimizeWindow, toggleMaximizeWindow, closeWindow };
}
