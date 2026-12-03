import type { RefObject } from 'react';
import { ShieldCheck, Trash2, Upload, X } from 'lucide-react';
import type { Locale } from '../contracts';
import { message } from '../i18n';
import type { InstalledPlugin } from '../../../../packages/plugin-sdk/src/registry';
import type { EditorFont, Theme } from '../types';

interface Props {
  locale: Locale;
  onToggleLocale(): void;
  theme: Theme;
  onChangeTheme(theme: Theme): void;
  copyMarkdown: boolean;
  onChangeCopyMarkdown(value: boolean): void;
  editorFont: EditorFont;
  onChangeEditorFont(font: EditorFont): void;
  editorFontSize: number;
  onChangeEditorFontSize(size: number): void;
  editorWidth: number;
  onChangeEditorWidth(width: number): void;
  plugins: InstalledPlugin[];
  pluginError: string;
  pluginInputRef: RefObject<HTMLInputElement | null>;
  onChoosePlugin(): void;
  onInstallPluginBytes(bytes: Uint8Array): void;
  onTogglePlugin(plugin: InstalledPlugin): void;
  onRemovePlugin(plugin: InstalledPlugin): void;
  onClose(): void;
}

export function SettingsModal(props: Props) {
  const t = (key: Parameters<typeof message>[1]) => message(props.locale, key);

  return (
    <div className="modal-backdrop" onClick={props.onClose}>
      <section className="settings-modal" onClick={event => event.stopPropagation()}>
        <header>
          <h2>{t('settings')}</h2>
          <button className="icon-button" title="Close" aria-label="Close" onClick={props.onClose}>
            <X size={18} />
          </button>
        </header>

        <div className="settings-row">
          <span>{t('language')}</span>
          <button className="secondary-command" onClick={props.onToggleLocale}>
            {props.locale === 'zh-CN' ? t('chinese') : t('english')}
          </button>
        </div>

        <div className="settings-row">
          <span>{t('theme')}</span>
          <select
            className="settings-select"
            value={props.theme}
            onChange={event => props.onChangeTheme(event.target.value as Theme)}
          >
            <option value="system">{t('themeSystem')}</option>
            <option value="light">{t('themeLight')}</option>
            <option value="dark">{t('themeDark')}</option>
          </select>
        </div>

        <label className="settings-row">
          <span>{t('copyMarkdownDefault')}</span>
          <input
            type="checkbox"
            checked={props.copyMarkdown}
            onChange={event => props.onChangeCopyMarkdown(event.target.checked)}
          />
        </label>

        <div className="settings-section editor-settings">
          <div className="settings-section-heading">
            <strong>{t('editorAppearance')}</strong>
          </div>
          <label className="settings-control">
            <span>{t('editorFont')}</span>
            <select
              className="settings-select"
              value={props.editorFont}
              onChange={event => props.onChangeEditorFont(event.target.value as EditorFont)}
            >
              <option value="system">{t('fontSystem')}</option>
              <option value="noto">{t('fontNoto')}</option>
              <option value="sarasa">{t('fontSarasa')}</option>
              <option value="jetbrains">{t('fontJetBrains')}</option>
            </select>
          </label>
          <label className="settings-control">
            <span>{t('editorFontSize')}</span>
            <span className="settings-range">
              <input
                type="range"
                min="12"
                max="24"
                step="1"
                value={props.editorFontSize}
                onChange={event => props.onChangeEditorFontSize(Number(event.target.value))}
              />
              <output>{props.editorFontSize}px</output>
            </span>
          </label>
          <label className="settings-control">
            <span>{t('editorWidth')}</span>
            <span className="settings-range">
              <input
                aria-label={t('editorWidth')}
                type="range"
                min="720"
                max="1600"
                step="40"
                value={props.editorWidth}
                onChange={event => props.onChangeEditorWidth(Number(event.target.value))}
              />
              <output>{props.editorWidth}px</output>
            </span>
          </label>
        </div>

        <div className="settings-section">
          <div className="settings-section-heading">
            <strong>{t('plugins')}</strong>
            <button className="secondary-command" onClick={props.onChoosePlugin}>
              <Upload size={14} />{t('installPlugin')}
            </button>
            <input
              ref={props.pluginInputRef}
              hidden
              type="file"
              accept=".markit-plugin"
              onChange={event => {
                const file = event.target.files?.[0];
                if (file) void file.arrayBuffer().then(bytes => props.onInstallPluginBytes(new Uint8Array(bytes)));
                event.currentTarget.value = '';
              }}
            />
          </div>

          {props.pluginError && (
            <p className="plugin-error">{t('pluginInstallError')}: {props.pluginError}</p>
          )}

          {props.plugins.length ? (
            <div className="plugin-list">
              {props.plugins.map(plugin => (
                <article className="plugin-row" key={plugin.manifest.id}>
                  <div className="plugin-info">
                    <strong>{plugin.manifest.name}</strong>
                    <span>{plugin.manifest.id} · v{plugin.manifest.version}</span>
                    <small>
                      {t('pluginPermissions')}: {plugin.manifest.permissions.length ? plugin.manifest.permissions.join(', ') : 'none'}
                    </small>
                  </div>
                  <div className="plugin-actions">
                    {(plugin.integrityVerified || plugin.signaturePresent) && (
                      <span title={plugin.integrityVerified ? t('pluginIntegrity') : t('pluginUnsigned')}>
                        <ShieldCheck size={14} />
                      </span>
                    )}
                    <button
                      className="icon-button"
                      title={plugin.enabled ? t('disablePlugin') : t('enablePlugin')}
                      aria-label={plugin.enabled ? t('disablePlugin') : t('enablePlugin')}
                      onClick={() => props.onTogglePlugin(plugin)}
                    >
                      <span className={`plugin-toggle ${plugin.enabled ? 'enabled' : ''}`} />
                    </button>
                    <button
                      className="icon-button"
                      title={t('removePlugin')}
                      aria-label={t('removePlugin')}
                      onClick={() => props.onRemovePlugin(plugin)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="empty-sidebar">{t('noPlugins')}</p>
          )}
        </div>
      </section>
    </div>
  );
}
