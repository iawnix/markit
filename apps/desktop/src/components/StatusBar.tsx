import { Code2, Eye, Focus, PanelLeft } from 'lucide-react';
import type { DocumentSnapshot, Locale } from '../contracts';
import { message } from '../i18n';

interface Props {
  locale: Locale;
  active: DocumentSnapshot | null;
  words: number;
  sidebarIsVisible: boolean;
  focusMode: boolean;
  onToggleSidebar(): void;
  onToggleFocus(): void;
  onChangeMode(mode: 'source' | 'live'): void;
}

export function StatusBar({ locale, active, words, sidebarIsVisible, focusMode, onToggleSidebar, onToggleFocus, onChangeMode }: Props) {
  const t = (key: Parameters<typeof message>[1]) => message(locale, key);

  return (
    <footer className="statusbar">
      <div className="statusbar-left">
        <button
          className="status-button"
          title={sidebarIsVisible ? t('hideSidebar') : t('showSidebar')}
          aria-label={sidebarIsVisible ? t('hideSidebar') : t('showSidebar')}
          onClick={onToggleSidebar}
        >
          <PanelLeft size={14} />
        </button>

        <div className="status-mode-switch" role="group" aria-label={`${t('source')} / ${t('preview')}`}>
          <button
            className={`status-mode-option ${active?.mode === 'source' ? 'selected' : ''}`}
            title={t('source')}
            aria-label={t('source')}
            disabled={!active}
            onClick={() => onChangeMode('source')}
          >
            <Code2 size={14} />
          </button>
          <button
            className={`status-mode-option ${active?.mode === 'live' ? 'selected' : ''}`}
            title={t('preview')}
            aria-label={t('preview')}
            disabled={!active}
            onClick={() => onChangeMode('live')}
          >
            <Eye size={14} />
          </button>
        </div>

        <button
          className="status-button"
          title={focusMode ? t('exitFocus') : t('focusMode')}
          aria-label={focusMode ? t('exitFocus') : t('focusMode')}
          onClick={onToggleFocus}
        >
          <Focus size={14} />
        </button>
      </div>

      <div className="statusbar-right">
        {active ? (
          <>
            <span title={t('wordCountHint')}>{words.toLocaleString()} {t('words')}</span>
            <span>{active.revision ? 'UTF-8' : 'Local'}</span>
            <span className={active.dirty ? 'status-dirty' : ''}>{active.dirty ? t('unsaved') : t('saved')}</span>
          </>
        ) : (
          <>
            <span>0 {t('words')}</span>
            <span>Local</span>
            <span>{t('saved')}</span>
          </>
        )}
      </div>
    </footer>
  );
}
