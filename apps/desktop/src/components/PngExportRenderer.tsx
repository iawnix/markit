import { useEffect, useState } from 'react';
import 'katex/dist/katex.min.css';
import { renderMarkdown } from '../../../../packages/markdown/src/index';

interface Props {
  source: string;
  citationMap: Record<string, number>;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] || ch));
}

export function renderStaticDocumentHtml(source: string, citationMap: Record<string, number>, katex: typeof import('katex').default | null): string {
  const placeholders = new Map<string, string>();
  let index = 0;
  const stash = (formula: string, displayMode: boolean) => {
    const token = `MARKITMATHPLACEHOLDER${index++}END`;
    let rendered: string;
    if (katex) {
      try {
        rendered = katex.renderToString(formula, {
          displayMode,
          throwOnError: false,
          strict: 'ignore',
          trust: false,
          output: 'htmlAndMathml',
          maxExpand: 1000,
          maxSize: 20,
        });
      } catch {
        rendered = escapeHtml(formula);
      }
    } else {
      rendered = escapeHtml(formula);
    }
    const tag = displayMode ? 'div' : 'span';
    const cls = displayMode ? 'md-math-display' : 'md-math-inline';
    placeholders.set(token, `<${tag} class="${cls}">${rendered}</${tag}>`);
    return token;
  };

  // Protect fenced code blocks from math substitution.
  const codeBlocks: string[] = [];
  let working = source.replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?^ {0,3}\1[ \t]*$/gm, match => {
    const id = `MARKITCODEBLOCK${codeBlocks.length}END`;
    codeBlocks.push(match);
    return id;
  });
  working = working.replace(/\$\$([\s\S]+?)\$\$/g, (_match, formula: string) => stash(formula.trim(), true));
  working = working.replace(/(?<!\\)(?<!\$)\$([^\n$]+?)\$(?!\$)/g, (_match, formula: string) => stash(formula.trim(), false));
  working = working.replace(/MARKITCODEBLOCK(\d+)END/g, (_match, idx: string) => codeBlocks[Number(idx)] || '');

  let html = renderMarkdown(working, citationMap);
  for (const [token, rendered] of placeholders) {
    html = html.replace(token, () => rendered);
  }
  return html;
}

/** Lightweight static Markdown renderer used offscreen for PNG export instead of mounting ProseMirror. */
export function PngExportRenderer({ source, citationMap }: Props) {
  const [html, setHtml] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const needsMath = source.includes('$');
    const run = async () => {
      const katex = needsMath ? (await import('katex')).default : null;
      if (!cancelled) setHtml(renderStaticDocumentHtml(source, citationMap, katex));
    };
    void run();
    return () => { cancelled = true; };
  }, [source, citationMap]);

  if (html === null) return null;
  return <div className="pm-editor" dangerouslySetInnerHTML={{ __html: html }} />;
}
