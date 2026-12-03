import { describe, expect, it } from 'vitest';
import citationsPlugin from '../plugins/citations/src/index';

describe('Markit Citations plugin', () => {
  it('registers commands and panel, inserts citations, and formats bibliographies with citeproc', async () => {
    const commands = new Map<string, (...args: unknown[]) => void | Promise<void>>();
    const panelUpdates: Array<{ id: string; content: { status?: string; items?: unknown[]; citations?: Record<string, number> } }> = [];
    const settings = new Map<string, string>();
    let source = '# Paper\n\nBody text.';

    const sampleItem = {
      key: 'ABCD1234',
      data: {
        key: 'ABCD1234',
        title: 'Local Markdown Workflows',
        date: '2025',
        creators: [{ creatorType: 'author', firstName: 'Ada', lastName: 'Lovelace' }],
      },
    };

    citationsPlugin.activate({
      registerCommand(command) {
        commands.set(command.id, command.run);
        return () => commands.delete(command.id);
      },
      registerPanel() {
        return () => undefined;
      },
      async readDocument() {
        return { source };
      },
      async updateDocument(next) {
        source = next;
      },
      async fetch() {
        return { status: 200, body: JSON.stringify([sampleItem]) };
      },
      async updatePanel(id, content) {
        panelUpdates.push({ id, content });
      },
      async readSetting(key) {
        return settings.get(key) ?? null;
      },
      async writeSetting(key, value) {
        settings.set(key, value);
      },
    });

    await commands.get('search-zotero')!('Markdown');
    expect(settings.has('search-cache')).toBe(true);
    expect(panelUpdates.at(-1)?.content.items).toHaveLength(1);

    await commands.get('insert-zotero-citation')!('ABCD1234');
    expect(source).toContain('[@ABCD1234]');
    expect(panelUpdates.at(-1)?.content.citations).toEqual({ ABCD1234: 1 });

    await commands.get('refresh-bibliography')!();
    expect(source).toContain('<!-- markedown:bibliography -->');
    expect(source).toContain('<!-- /markedown:bibliography -->');
    expect(source).toContain('Local Markdown Workflows');
  });
});
