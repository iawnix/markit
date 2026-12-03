import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { Puzzle } from 'lucide-react';
import { FilesPanel } from '../FilesPanel';
import type { DirectoryEntry, DocumentSnapshot, Locale, OutlineEntry } from '../contracts';
import { message } from '../i18n';
import {
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  type PluginCommandContribution,
  type PluginPanelContribution,
  type SidebarTab,
} from '../types';

interface Props {
  locale: Locale;
  sidebar: SidebarTab;
  onSelectSidebar(tab: SidebarTab): void;
  sidebarWidth: number;
  onSetSidebarWidth(width: number): void;
  onAdjustSidebarWidth(delta: number): void;
  onBeginResize(event: ReactPointerEvent<HTMLDivElement>): void;
  onResize(event: ReactPointerEvent<HTMLDivElement>): void;
  onEndResize(event: ReactPointerEvent<HTMLDivElement>): void;
  projectRoot: string | null;
  documents: DocumentSnapshot[];
  activeId: string | null;
  fileRefresh: number;
  onSelectDocument(id: string): void;
  onOpenEntry(entry: DirectoryEntry): void;
  onOpenProject(): void;
  onCloseProject(): void;
  onNewDocument(): void;
  onRefreshFiles(): void;
  onSelectDirectory(path: string): void;
  headings: OutlineEntry[];
  activeHeadingIndex: number;
  onJumpToHeading(item: OutlineEntry): void;
  query: string;
  onQueryChange(value: string): void;
  replacement: string;
  onReplacementChange(value: string): void;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  replaceInputRef?: RefObject<HTMLInputElement | null>;
  searchIndex: number;
  searchResults: Array<{ offset: number; text: string }>;
  onJumpToSearch(offset: number, index: number): void;
  onReplaceCurrent(): void;
  onReplaceAll(): void;
  pluginPanels: PluginPanelContribution[];
  pluginCommands: PluginCommandContribution[];
  selectedPluginPanel: PluginPanelContribution | null;
  onSelectPluginPanel(panel: PluginPanelContribution): void;
  onRunPluginCommand(command: PluginCommandContribution, args?: unknown[]): void;
  onRunPanelAction(panel: PluginPanelContribution, action: { id: string; args?: unknown[] }): void;
}

export function Sidebar(props: Props) {
  const { locale, sidebar, pluginPanels, selectedPluginPanel } = props;
  const t = (key: Parameters<typeof message>[1]) => message(locale, key);

  return (
    <aside className="sidebar">
      <div className="sidebar-tabs">
        {([['files', t('files')], ['outline', t('outline')], ['search', t('search')]] as const).map(([id, label]) => (
          <button
            key={id}
            className={sidebar === id ? 'selected' : ''}
            title={label}
            aria-label={label}
            onClick={() => props.onSelectSidebar(id)}
          >
            {label}
          </button>
        ))}
        {pluginPanels.map(panel => (
          <button
            key={`${panel.pluginId}:${panel.id}`}
            className={sidebar === 'plugin' && selectedPluginPanel?.pluginId === panel.pluginId && selectedPluginPanel.id === panel.id ? 'selected' : ''}
            title={panel.title}
            aria-label={panel.title}
            onClick={() => {
              props.onSelectSidebar('plugin');
              props.onSelectPluginPanel(panel);
            }}
          >
            {panel.title}
          </button>
        ))}
      </div>

      <div className="sidebar-content">
        {sidebar === 'files' && (
          <FilesPanel
            projectRoot={props.projectRoot}
            documents={props.documents}
            activeId={props.activeId}
            locale={locale}
            refresh={props.fileRefresh}
            onSelect={props.onSelectDocument}
            onOpen={props.onOpenEntry}
            onOpenProject={props.onOpenProject}
            onCloseProject={props.onCloseProject}
            onNew={props.onNewDocument}
            onRefresh={props.onRefreshFiles}
            onDirectory={props.onSelectDirectory}
          />
        )}

        {sidebar === 'outline' && (
          <>
            <div className="sidebar-heading">
              <span>{t('outline')}</span>
              <span className="count">{props.headings.length}</span>
            </div>
            {props.headings.length ? (
              <nav className="outline-list">
                {props.headings.map((item, index) => (
                  <button
                    key={item.id}
                    className={index === props.activeHeadingIndex ? 'active' : ''}
                    style={{ paddingLeft: `${12 + item.level * 10}px` }}
                    onClick={() => props.onJumpToHeading(item)}
                  >
                    {item.text}
                  </button>
                ))}
              </nav>
            ) : (
              <p className="empty-sidebar">{t('noOutline')}</p>
            )}
          </>
        )}

        {sidebar === 'search' && (
          <>
            <div className="sidebar-heading">
              <span>{t('search')}</span>
              <span className="count">{props.query ? props.searchResults.length : ''}</span>
            </div>
            <input
              ref={props.searchInputRef}
              className="sidebar-search"
              value={props.query}
              onChange={event => props.onQueryChange(event.target.value)}
              placeholder={t('search')}
            />
            <input
              ref={props.replaceInputRef}
              className="sidebar-search"
              value={props.replacement}
              onChange={event => props.onReplacementChange(event.target.value)}
              placeholder={t('replacePlaceholder')}
              disabled={!props.query.trim()}
            />
            <div className="search-actions">
              <button
                className="secondary-command"
                onClick={props.onReplaceCurrent}
                disabled={!props.query.trim() || !props.searchResults.length}
              >
                {t('replaceCurrent')}
              </button>
              <button
                className="secondary-command"
                onClick={props.onReplaceAll}
                disabled={!props.query.trim() || !props.searchResults.length}
              >
                {t('replaceAll')}
              </button>
            </div>
            {props.query && props.searchResults.length ? (
              <div className="search-results">
                {props.searchResults.map((result, index) => (
                  <button
                    className={`search-result ${index === props.searchIndex ? 'active' : ''}`}
                    key={`${result.offset}:${index}`}
                    onClick={() => props.onJumpToSearch(result.offset, index)}
                  >
                    <strong>{result.text}</strong>
                    <small>#{index + 1}</small>
                  </button>
                ))}
              </div>
            ) : props.query ? (
              <p className="empty-sidebar">{t('searchNoResults')}</p>
            ) : (
              <p className="empty-sidebar">{t('searchHint')}</p>
            )}
          </>
        )}

        {sidebar === 'plugin' && selectedPluginPanel && (
          <div className="plugin-panel">
            <div className="sidebar-heading">
              <span>{selectedPluginPanel.title}</span>
              <span className="count"><Puzzle size={13} /></span>
            </div>
            {selectedPluginPanel.searchCommand && (
              <input
                className="plugin-panel-search"
                aria-label={t('pluginSearchPlaceholder')}
                placeholder={t('pluginSearchPlaceholder')}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    const command = props.pluginCommands.find(item => item.pluginId === selectedPluginPanel.pluginId && item.id === selectedPluginPanel.searchCommand);
                    if (command) props.onRunPluginCommand(command, [(event.currentTarget as HTMLInputElement).value]);
                  }
                }}
              />
            )}
            {selectedPluginPanel.content?.status && (
              <p className="plugin-panel-status">{selectedPluginPanel.content.status}</p>
            )}
            {selectedPluginPanel.content?.items?.length ? (
              <div className="plugin-panel-items">
                {selectedPluginPanel.content.items.map(item => (
                  <button
                    className="plugin-panel-item"
                    key={item.id}
                    onClick={() => item.command && props.onRunPanelAction(selectedPluginPanel, item.command)}
                    disabled={!item.command}
                  >
                    <strong>{item.title}</strong>
                    {item.meta && <small>{item.meta}</small>}
                  </button>
                ))}
              </div>
            ) : (
              <p className="plugin-panel-status">{t('pluginNoResults')}</p>
            )}
            {selectedPluginPanel.attribution && (
              <p className="plugin-panel-attribution">{selectedPluginPanel.attribution}</p>
            )}
          </div>
        )}
      </div>

      <div
        className="sidebar-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label={t('resizeSidebar')}
        aria-valuemin={SIDEBAR_MIN_WIDTH}
        aria-valuemax={SIDEBAR_MAX_WIDTH}
        aria-valuenow={props.sidebarWidth}
        tabIndex={0}
        onPointerDown={props.onBeginResize}
        onPointerMove={props.onResize}
        onPointerUp={props.onEndResize}
        onPointerCancel={props.onEndResize}
        onDoubleClick={() => props.onSetSidebarWidth(SIDEBAR_DEFAULT_WIDTH)}
        onKeyDown={event => {
          if (event.key === 'ArrowLeft') { event.preventDefault(); props.onAdjustSidebarWidth(-16); }
          if (event.key === 'ArrowRight') { event.preventDefault(); props.onAdjustSidebarWidth(16); }
          if (event.key === 'Home') { event.preventDefault(); props.onSetSidebarWidth(SIDEBAR_MIN_WIDTH); }
          if (event.key === 'End') { event.preventDefault(); props.onSetSidebarWidth(SIDEBAR_MAX_WIDTH); }
        }}
      />
    </aside>
  );
}
