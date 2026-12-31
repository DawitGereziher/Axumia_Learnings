import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Fragment, type ReactNode } from 'react';

export type LegalDoc = 'privacy' | 'terms' | 'cookies' | 'accessibility';

/** Reads web/legal/<doc>.<locale>.md, falling back to English. Runs on the server only. */
export function readLegal(doc: LegalDoc, locale: string): string {
  const dir = join(process.cwd(), 'legal');
  const localized = join(dir, `${doc}.${locale}.md`);
  return readFileSync(existsSync(localized) ? localized : join(dir, `${doc}.en.md`), 'utf8');
}

/** **bold** and `code` inside a line; everything else is plain text (no HTML is ever passed through). */
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const token = m[0];
    out.push(
      token.startsWith('**')
        ? <strong key={m.index}>{token.slice(2, -2)}</strong>
        : <code key={m.index}>{token.slice(1, -1)}</code>,
    );
    last = m.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const cell = (row: string) => row.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

/**
 * A small Markdown subset for the legal drafts: #-headings, paragraphs, "- " lists and pipe
 * tables. Kept here so the legal texts can be edited as plain files without a new library.
 */
export function renderLegal(markdown: string): ReactNode {
  const blocks = markdown.replace(/\r\n/g, '\n').split(/\n{2,}/);
  return blocks.map((block, i) => {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    if (lines.length === 0) return null;
    const first = lines[0];
    const heading = /^(#{1,3})\s+(.*)$/.exec(first);
    if (heading) {
      const level = heading[1].length;
      const content = inline(heading[2]);
      if (level === 1) return <h1 key={i}>{content}</h1>;
      if (level === 2) return <h2 key={i}>{content}</h2>;
      return <h3 key={i}>{content}</h3>;
    }
    if (lines.every((l) => /^\s*-\s+/.test(l))) {
      return <ul key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*-\s+/, ''))}</li>)}</ul>;
    }
    if (lines.length >= 2 && lines.every((l) => l.trim().startsWith('|')) && /^\|[\s|:-]+\|$/.test(lines[1].trim())) {
      const head = cell(lines[0]);
      return (
        <div key={i} style={{ overflowX: 'auto' }}>
          <table>
            <thead><tr>{head.map((h, j) => <th key={j} scope="col">{inline(h)}</th>)}</tr></thead>
            <tbody>
              {lines.slice(2).map((row, r) => (
                <tr key={r}>{cell(row).map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    return <p key={i}>{lines.map((l, j) => <Fragment key={j}>{j > 0 && ' '}{inline(l)}</Fragment>)}</p>;
  });
}
