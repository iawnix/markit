import type { RefObject } from 'react';
import { Menu, Minus, Square, X } from 'lucide-react';
import type { DocumentSnapshot, Locale } from '../contracts';
import { message } from '../i18n';
import { titleFor } from '../types';

interface Props {
  locale: Locale;
  active: DocumentSnapshot | null;
  menuOpen: boolean;
  menuTriggerRef: RefObject<HTMLButtonElement | null>;
  onToggleMenu(): void;
  onOpenMenu(): void;
  onMinimize(): void;
  onToggleMaximize(): void;
  onClose(): void;
}

export function TitleBar({ locale, active, menuOpen, menuTriggerRef, onToggleMenu, onOpenMenu, onMinimize, onToggleMaximize, onClose }: Props) {
  const t = (key: Parameters<typeof message>[1]) => message(locale, key);
  const title = active ? titleFor(active.path, locale) : 'Markit';

  return (
    <header className="titlebar" data-tauri-drag-region="deep">
      <div className="titlebar-left">
        <button
          ref={menuTriggerRef}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? 'command-menu' : undefined}
          onKeyDown={event => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              onOpenMenu();
            }
          }}
          className="menu-trigger"
          data-tauri-drag-region="false"
          title={t('menu')}
          aria-label={t('menu')}
          onClick={onToggleMenu}
        >
          <Menu size={16} />
        </button>
        <div className="brand" title="Markit">
          <strong>Markit</strong>
        </div>
      </div>

      <div className="titlebar-title" title={title}>
        <span className="titlebar-document">{title}</span>
        {active && (
          <span
            className={`titlebar-status ${active.dirty ? 'dirty' : ''}`}
            aria-label={active.dirty ? t('unsaved') : t('saved')}
          />
        )}
      </div>

      <div className="titlebar-actions">
        <div className="window-controls" data-tauri-drag-region="false" aria-label="Window controls">
          <button className="window-control" title="Minimize" aria-label="Minimize" onClick={onMinimize}>
            <Minus size={15} />
          </button>
          <button className="window-control" title="Maximize" aria-label="Maximize" onClick={onToggleMaximize}>
            <Square size={13} />
          </button>
          <button className="window-control window-control-close" title="Close" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
      </div>
    </header>
  );
}
