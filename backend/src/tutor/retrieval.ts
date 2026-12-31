/**
 * Finds the course passages a question is about (phase B). Plain keyword scoring (BM25), which
 * works for Amharic and English without an embedding service and runs in a few milliseconds
 * for a course's worth of text.
 */

export interface Passage {
  lesson_id: string;
  lesson_title: string;
  text: string;
}

const STOP = new Set(
  (
    'a an the and or but of to in on at for with from by is are was were be been it this that ' +
    'these those what which who how why when where do does did can could would should i you we ' +
    'they he she me my your our their about into than then so if not no yes please explain tell ' +
    'ነው ናቸው እና ወይም ግን ላይ ውስጥ ከ ወደ ይህ ያ እነዚህ ምን ማን እንዴት ለምን መቼ የት'
  ).split(/\s+/),
);

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[\s\p{P}\p{S}፡።፣፤፥፦፧፨]+/u)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

/** Splits long text into overlapping windows of about `size` words. */
export function chunk(text: string, size = 120, overlap = 30): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length === 0) return [];
  if (words.length <= size) return [words.join(' ')];
  const out: string[] = [];
  for (let i = 0; i < words.length; i += size - overlap) {
    out.push(words.slice(i, i + size).join(' '));
    if (i + size >= words.length) break;
  }
  return out;
}

/** Top passages for a query by BM25. Passages with no shared word are never returned. */
export function rank(
  query: string,
  passages: Passage[],
  k = 4,
): (Passage & { score: number })[] {
  const q = [...new Set(tokens(query))];
  if (q.length === 0 || passages.length === 0) return [];
  const docs = passages.map((p) => tokens(`${p.lesson_title} ${p.text}`));
  const avg = docs.reduce((n, d) => n + d.length, 0) / docs.length || 1;
  const df = new Map<string, number>();
  for (const d of docs)
    for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const N = docs.length;
  const k1 = 1.2;
  const b = 0.75;
  const scored = passages.map((p, i) => {
    const d = docs[i];
    const tf = new Map<string, number>();
    for (const t of d) tf.set(t, (tf.get(t) ?? 0) + 1);
    let score = 0;
    for (const t of q) {
      const f = tf.get(t);
      if (!f) continue;
      const n = df.get(t) ?? 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score +=
        (idf * (f * (k1 + 1))) / (f + k1 * (1 - b + (b * d.length) / avg));
    }
    return { ...p, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
