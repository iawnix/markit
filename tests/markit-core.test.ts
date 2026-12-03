import { describe, expect, it } from 'vitest';
import { extractHeadings, renderHtmlDocument, renderMarkdown, slugForHeading } from '../packages/markdown/src/index';
import { normalizePermissions, requiresPrompt } from '../packages/plugin-sdk/src/permissions';
import { PluginRegistry } from '../packages/plugin-sdk/src/registry';
import { validateManifest } from '../packages/plugin-sdk/src/index';
import { parsePluginPackage } from '../packages/plugin-sdk/src/package';
import { strToU8, zipSync } from 'fflate';
import { patchSource, replaceText } from '../packages/editor/src/source-map';
import { renderStaticDocumentHtml } from '../apps/desktop/src/components/PngExportRenderer';

describe('Markit Markdown core', () => {
  it('extracts a stable heading outline with source offsets and ignores fenced code blocks', () => {
    const source = '# Intro\n\n```python\n# not a heading\n```\n\n~~~\n## also not a heading\n~~~\n\n## Design\n';
    const headings = extractHeadings(source);
    expect(headings.map(item => [item.level, item.text])).toEqual([[1, 'Intro'], [2, 'Design']]);
    expect(headings[1].offset).toBe(source.indexOf('## Design'));
    expect(slugForHeading('A useful section')).toBe('a-useful-section');
  });

  it('renders footnotes and inline Zotero citations cleanly', () => {
    const source = 'A note[^source] with [@ABCD1234; @EFGH5678].\n\n[^source]: Supporting *detail*.\n';
    const html = renderHtmlDocument(source, 'Footnotes', { ABCD1234: 1, EFGH5678: 2 });
    expect(html).toContain('class="footnote-ref"');
    expect(html).toContain('Supporting <em>detail</em>.');
    expect(html).toContain('class="md-citation-inline"');
    expect(html).toContain('[1, 2]');
    expect(renderMarkdown('Unresolved [@ABCD1234].', {})).toContain('[@ABCD1234]');
  });

  it('exports a complete HTML document without enabling raw HTML', () => {
    const html = renderHtmlDocument('# Title\n\n<script>alert(1)</script>\n', 'A <title>');
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('<title>A &lt;title&gt;</title>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
  });

  it('escapes raw HTML in static PNG export math fallback and preserves fenced code blocks', () => {
    const source = 'Inline $<img onerror=alert(1)>$ and citation [@ABCD1234].\n\n```bash\necho "$HOME"\n```\n';
    const html = renderStaticDocumentHtml(source, { ABCD1234: 1 }, null);
    expect(html).toContain('&lt;img onerror=alert(1)&gt;');
    expect(html).not.toContain('<img onerror');
    expect(html).toContain('class="md-citation-inline"');
    expect(html).toContain('echo &quot;$HOME&quot;');
  });

  it('patches source ranges and replaces matches without interpreting replacement syntax', () => {
    expect(patchSource('Hello world', 6, 11, 'Markit')).toBe('Hello Markit');
    expect(replaceText('Alpha alpha $1', 'alpha', '$2')).toBe('$2 alpha $1');
    expect(replaceText('Alpha alpha', 'alpha', '$&', true)).toBe('$& $&');
  });

  it('normalizes plugin permissions and identifies prompts', () => {
    expect(normalizePermissions(['document.read', 'network', 'network', 'unknown'])).toEqual(['document.read', 'network']);
    expect(requiresPrompt('network')).toBe(true);
    expect(requiresPrompt('document.read')).toBe(false);
  });

  it('registers, enables and removes versioned plugins without duplicate IDs', () => {
    const registry = new PluginRegistry();
    const manifest = { id: 'markit.example', name: 'Example', version: '1.0.0', apiVersion: 1, entry: 'dist/index.js', permissions: ['document.read' as const], contributions: [{ type: 'panel' as const, id: 'example' }] };
    expect(registry.install(manifest).enabled).toBe(false);
    expect(registry.setEnabled('markit.example', true).enabled).toBe(true);
    expect(() => registry.install(manifest)).toThrow('already installed');
    expect(registry.remove('markit.example')).toBe(true);
  });

  it('rejects undeclared plugin permissions at manifest validation time', () => {
    expect(validateManifest({ id: 'markit.bad', name: 'Bad', version: '1.0.0', apiVersion: 1, entry: 'index.js', permissions: ['network.elevated'], contributions: [] })).toBe(false);
  });

  it('validates plugin archives and rejects unsafe paths, oversized files, and incomplete integrity', async () => {
    const manifest = JSON.stringify({ id: 'markit.archive', name: 'Archive', version: '1.0.0', apiVersion: 1, entry: 'dist/index.js', permissions: [], contributions: [] });
    const manifestBytes = strToU8(manifest);
    const entry = strToU8('export default {};');
    const valid = zipSync({ 'manifest.json': manifestBytes, 'dist/index.js': entry });
    await expect(parsePluginPackage(valid)).resolves.toMatchObject({ manifest: { id: 'markit.archive' }, entrySource: 'export default {};', integrityVerified: false });

    const traversal = zipSync({ '../escape.js': entry, 'manifest.json': manifestBytes, 'dist/index.js': entry });
    await expect(parsePluginPackage(traversal)).rejects.toThrow('unsafe path');

    // Highly compressible 17 MiB payload should be rejected before inflation exceeds the 16 MiB limit.
    const oversized = zipSync({ 'manifest.json': manifestBytes, 'dist/index.js': new Uint8Array(17 * 1024 * 1024) });
    await expect(parsePluginPackage(oversized)).rejects.toThrow('exceeds the 16 MiB limit');

    const tampered = zipSync({ 'manifest.json': manifestBytes, 'dist/index.js': entry, 'integrity.json': strToU8(JSON.stringify({ 'dist/index.js': '0'.repeat(64) })) });
    await expect(parsePluginPackage(tampered)).rejects.toThrow('integrity check failed');

    const emptyIntegrity = zipSync({ 'manifest.json': manifestBytes, 'dist/index.js': entry, 'integrity.json': strToU8('{}') });
    await expect(parsePluginPackage(emptyIntegrity)).rejects.toThrow('integrity manifest is invalid');

    const sha = async (bytes: Uint8Array) => {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
      return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
    };
    const partialIntegrity = zipSync({ 'manifest.json': manifestBytes, 'dist/index.js': entry, 'integrity.json': strToU8(JSON.stringify({ 'manifest.json': await sha(manifestBytes) })) });
    await expect(parsePluginPackage(partialIntegrity)).rejects.toThrow('must cover manifest.json and the entry file');

    const fullIntegrity = zipSync({ 'manifest.json': manifestBytes, 'dist/index.js': entry, 'integrity.json': strToU8(JSON.stringify({ 'manifest.json': await sha(manifestBytes), 'dist/index.js': await sha(entry) })) });
    await expect(parsePluginPackage(fullIntegrity)).resolves.toMatchObject({ integrityVerified: true });
  });

  it('persists plugin enablement through a fresh registry', () => {
    const registry = new PluginRegistry();
    registry.install({ id: 'markit.persist', name: 'Persist', version: '1.0.0', apiVersion: 1, entry: 'index.js', permissions: [], contributions: [] });
    registry.setEnabled('markit.persist', true);
    expect(new PluginRegistry(registry.toJSON()).get('markit.persist')?.enabled).toBe(true);
  });
});
