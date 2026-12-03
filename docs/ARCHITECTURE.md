# Architecture

Markit is a Tauri 2 desktop application. React and TypeScript implement the
interface in `apps/desktop/src`; Rust handles files, image resources and
platform services in `apps/desktop/src-tauri`. Typed commands, binary IPC and
events connect the two layers.

## Documents and editing

Markdown is the stored document format. Each open document tracks its source,
saved source, file revision, selection, scroll position and editing mode.
CodeMirror 6 provides both source editing and live preview decorations
(`CodeMirrorEditor.tsx` and `live-preview.ts`), including GFM tables, task
lists, fenced code highlighting, local image previews and inline/block KaTeX
math.

Rust preserves UTF-8 BOM and line endings, writes files atomically, runs heavy
I/O and image operations asynchronously off the UI thread and checks file
revisions before saving. The frontend polls for external changes while visible
and prompts when a file changes on disk. Unsaved document snapshots are stored
in the Tauri application configuration directory, offered for recovery at the
next launch and cleared on clean/discarded window close.

## Desktop window and frontend modules

Tauri handles dragging and platform-specific double-click behavior for the
custom titlebar (`TitleBar.tsx`). Buttons are excluded from the drag region.

`useWindowLifecycle` persists window geometry and manages the close-request
listener. A clean window closes immediately; an edited document opens a save,
discard or cancel dialog. Tauri's `onCloseRequested` helper finishes an
accepted close with `destroy()`, so the main window capability grants both
`allow-close` and `allow-destroy`.

UI responsibilities are split across focused modules in `apps/desktop/src`:

- `components/`: `TitleBar`, `Sidebar`, `StatusBar`, `SettingsModal`, `Dialogs`, `PngExportRenderer`, `ErrorBoundary`
- `hooks/`: `useWindowLifecycle`, `usePluginManager`
- Root modules: `App`, `CodeMirrorEditor`, `live-preview`, `CommandMenu`, `FilesPanel`, `bridge`, `document-paths`, `document-resources`, `markdown-assets`, `editor-clipboard`

PNG exports use the lightweight static `PngExportRenderer` (powered by
`packages/markdown` and KaTeX) rendered into an offscreen container and
captured via `html-to-image`.

## Packages

| Path | Responsibility |
| --- | --- |
| `apps/desktop` | React interface, CodeMirror live editor and desktop bridge |
| `apps/desktop/src-tauri` | Async Rust file services, image validation/handling and platform integration |
| `packages/contracts` | Document, revision and plugin data types |
| `packages/markdown` | Markdown rendering, word statistics and fence-aware heading extraction |
| `packages/editor` | Source range patching and safe replacement utilities |
| `packages/plugin-sdk` | Plugin archive validation, permissions and sandboxed Worker host |
| `plugins/citations` | Self-contained Zotero integration and citeproc formatting |

## Plugins

A `.markit-plugin` archive contains a manifest, a bundled entry module and an
optional integrity record. `parsePluginPackage` enforces path safety, zip-bomb
size limits before inflation and complete SHA-256 coverage of `manifest.json`
and the entry module when `integrity.json` is present.

Plugin code runs in a dedicated Worker whose direct network/storage globals
(`fetch`, `indexedDB`, `WebSocket`, `BroadcastChannel`, etc.) are locked down
prior to loading plugin code. Commands, document updates, declared panels,
settings and local Zotero network requests pass through `PluginWorkerHost` with
permission enforcement and bounded deactivation timeouts.

The Citations plugin stores search results through the settings API, formats
bibliographies with citeproc-js and sends citation-number mappings to the
HTML/PNG exporters. Citation keys remain in the Markdown source.

See the [plugin development guide](../resources/Extensions.md) and
[Citations documentation](../plugins/citations/README.md).

## Project browsing and document resources

`projectRoot` is optional and independent of document paths. Opening a file never
sets the project root. `FilesPanel` renders open documents and a lazily loaded
project tree, preserving manual expansion and refreshing on focus or file writes.
Project selection is persisted separately from unsaved-document recovery.

`document-paths` handles native paths and Markdown URL encoding. `markdown-assets`
uses the Markdown syntax tree to locate inline and reference images, excluding
code examples. Copies rewrite only image occurrences, preserving shared reference
definitions and non-image links. `document-resources` prepares portable copies
and embedded HTML images. ZIP exports use the same prepared copy over Tauri
binary IPC.

The Rust resource service resolves canonical image paths against the document
directory, explicit project root and document-specific folder grants, validating
symlinks before creating any directory. `AssetRegistry` deduplicates asset
tokens per canonical path with bounded FIFO eviction. New imported assets go
into `<document-stem>.assets/`, batches are validated before writing, filenames
are unique and failed writes or copy saves roll back new files.
