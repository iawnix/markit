import { X } from 'lucide-react';
import type { Locale } from '../contracts';
import { basename } from '../document-paths';
import { message } from '../i18n';
import type { ImagePreviewState, PendingCloseState } from '../types';

export function ImagePreviewModal({ locale, preview, hasActive, onInsert, onClose }: {
  locale: Locale;
  preview: ImagePreviewState;
  hasActive: boolean;
  onInsert(path: string): void;
  onClose(): void;
}) {
  const t = (key: Parameters<typeof message>[1]) => message(locale, key);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="image-preview-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('imagePreview')}
        onClick={event => event.stopPropagation()}
      >
        <header>
          <strong>{basename(preview.path)}</strong>
          <button className="icon-button" aria-label={t('cancel')} onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <img src={preview.url} alt={basename(preview.path)} />
        <footer>
          <button
            className="primary-command"
            disabled={!hasActive}
            onClick={() => { onInsert(preview.path); onClose(); }}
          >
            {t('insertIntoDocument')}
          </button>
        </footer>
      </section>
    </div>
  );
}

export function AboutModal({ locale, version, onClose }: { locale: Locale; version: string; onClose(): void }) {
  const t = (key: Parameters<typeof message>[1]) => message(locale, key);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="about-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        data-testid="about-dialog"
        onClick={event => event.stopPropagation()}
      >
        <button className="icon-button about-close" title="Close" aria-label="Close" onClick={onClose}>
          <X size={18} />
        </button>
        <div className="about-mark" aria-hidden="true">M</div>
        <h2 id="about-title">Markit</h2>
        <p className="about-description">{t('appDescription')}</p>
        <p className="about-version">v{version}</p>
        <p className="about-license">{t('license')}</p>
      </section>
    </div>
  );
}

export function CloseConfirmModal({ locale, pendingClose, onDiscard, onCancel, onSaveAndClose }: {
  locale: Locale;
  pendingClose: PendingCloseState;
  onDiscard(): void;
  onCancel(): void;
  onSaveAndClose(): void;
}) {
  const t = (key: Parameters<typeof message>[1]) => message(locale, key);
  return (
    <div className="modal-backdrop" data-testid="close-confirm" onClick={onCancel}>
      <section
        className="close-confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="close-unsaved-title"
        onClick={event => event.stopPropagation()}
      >
        <header>
          <h2 id="close-unsaved-title">{t('closeUnsavedTitle')}</h2>
          <button className="icon-button" title={t('cancel')} aria-label={t('cancel')} onClick={onCancel}>
            <X size={18} />
          </button>
        </header>
        <p className="close-confirm-body">
          {pendingClose.windowClose ? t('closeWindowUnsavedBody') : t('closeUnsavedBody').replace('{title}', pendingClose.title)}
        </p>
        <footer className="close-confirm-actions">
          <button className="secondary-command" onClick={onDiscard}>{t('discardChanges')}</button>
          <button className="secondary-command" onClick={onCancel}>{t('cancel')}</button>
          <button className="primary-command" onClick={onSaveAndClose}>{t('saveAndClose')}</button>
        </footer>
      </section>
    </div>
  );
}

export function LinkEditorModal({ locale, value, onChange, onResolve }: {
  locale: Locale;
  value: string;
  onChange(value: string): void;
  onResolve(value: string | null): void;
}) {
  const t = (key: Parameters<typeof message>[1]) => message(locale, key);
  return (
    <div className="modal-backdrop" onClick={() => onResolve(null)}>
      <section
        className="link-editor-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="link-editor-title"
        onClick={event => event.stopPropagation()}
      >
        <header>
          <h2 id="link-editor-title">{t('linkEditorTitle')}</h2>
          <button className="icon-button" title={t('cancel')} aria-label={t('cancel')} onClick={() => onResolve(null)}>
            <X size={18} />
          </button>
        </header>
        <label className="link-editor-field">
          <span>{t('linkURL')}</span>
          <input
            autoFocus
            value={value}
            onChange={event => onChange(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') { event.preventDefault(); onResolve(value); }
              if (event.key === 'Escape') { event.preventDefault(); onResolve(null); }
            }}
          />
        </label>
        <footer className="link-editor-actions">
          <button className="secondary-command" onClick={() => onResolve(null)}>{t('cancel')}</button>
          <button className="primary-command" onClick={() => onResolve(value)}>{t('apply')}</button>
        </footer>
      </section>
    </div>
  );
}

export function ErrorToast({ locale, message: errorText, onDismiss }: { locale: Locale; message: string; onDismiss(): void }) {
  const t = (key: Parameters<typeof message>[1]) => message(locale, key);
  return (
    <div className="error-toast" role="alert">
      <div className="error-toast-content">
        <strong>{t('errorTitle')}</strong>
        <span>{errorText}</span>
      </div>
      <button className="icon-button" title={t('closeError')} aria-label={t('closeError')} onClick={onDismiss}>
        <X size={16} />
      </button>
    </div>
  );
}
