import { XMLParser } from 'fast-xml-parser';
import { TRUE_FALSE_OPTIONS } from './grading';

/**
 * QTI 3.0 question exchange (1EdTech QTI 3.0, with the equivalent QTI 2.1 elements on import).
 * Pure functions: no I/O. The subset matches Axumia's question types: single-answer choice
 * (multiple choice and true/false) and text entry with accepted answers.
 */

export const QTI3_NS = 'http://www.imsglobal.org/xsd/imsqtiasi_v3p0';
export const LIMITS = {
  items: 500,
  text: 5000,
  options: 20,
  option: 1000,
  answers: 50,
};

export interface QtiQuestion {
  question: string;
  type: 'multiple_choice' | 'multiple_select' | 'true_false' | 'text';
  options: string[];
  correct: string;
  accepted_answers: string[];
  explanation: string | null;
  points: number;
}

export interface QtiSkipped {
  file: string;
  identifier: string | null;
  reason: string;
}

export class QtiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

// ── Export ────────────────────────────────────────────────────────────────────

const x = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&apos;',
      })[c]!,
  );

const para = (s: string) =>
  s
    .split(/\n{2,}/)
    .map((p) => `<p>${x(p.trim()).replace(/\n/g, '<br/>')}</p>`)
    .join('');

export interface ExportQuestion extends QtiQuestion {
  id: string;
}

/** One qti-assessment-item. Response processing is written out, so any QTI 3 player can score it. */
export function itemXml(q: ExportQuestion): string {
  const id = `Q-${q.id}`;
  const points = Math.max(q.points, 1);
  const feedback = q.explanation
    ? `<qti-outcome-declaration identifier="FEEDBACK" cardinality="single" base-type="identifier"/>`
    : '';
  const setFeedback = q.explanation
    ? `<qti-set-outcome-value identifier="FEEDBACK"><qti-base-value base-type="identifier">EXPLANATION</qti-base-value></qti-set-outcome-value>`
    : '';
  const modal = q.explanation
    ? `<qti-modal-feedback outcome-identifier="FEEDBACK" identifier="EXPLANATION" show-hide="show">${para(q.explanation)}</qti-modal-feedback>`
    : '';
  const outcomes =
    `<qti-outcome-declaration identifier="SCORE" cardinality="single" base-type="float"><qti-default-value><qti-value>0</qti-value></qti-default-value></qti-outcome-declaration>` +
    `<qti-outcome-declaration identifier="MAXSCORE" cardinality="single" base-type="float"><qti-default-value><qti-value>${points}</qti-value></qti-default-value></qti-outcome-declaration>` +
    feedback;

  let declaration: string;
  let body: string;
  let processing: string;
  if (q.type === 'text') {
    const answers = [q.correct, ...q.accepted_answers].filter(
      (a, i, all) => a && all.indexOf(a) === i,
    );
    declaration =
      `<qti-response-declaration identifier="RESPONSE" cardinality="single" base-type="string">` +
      `<qti-correct-response>${answers.map((a) => `<qti-value>${x(a)}</qti-value>`).join('')}</qti-correct-response>` +
      `<qti-mapping default-value="0">${answers
        .map(
          (a) =>
            `<qti-map-entry map-key="${x(a)}" mapped-value="${points}" case-sensitive="false"/>`,
        )
        .join('')}</qti-mapping></qti-response-declaration>`;
    body = `${para(q.question)}<p><qti-text-entry-interaction response-identifier="RESPONSE" expected-length="${Math.min(Math.max(...answers.map((a) => a.length), 10), 200)}"/></p>`;
    processing = `<qti-response-processing><qti-set-outcome-value identifier="SCORE"><qti-map-response identifier="RESPONSE"/></qti-set-outcome-value>${setFeedback}</qti-response-processing>`;
  } else {
    // Several right answers: the learner must pick exactly that set (max-choices 0 = any number)
    const many = q.type === 'multiple_select';
    const right = many
      ? q.correct.split(',').map((c) => Number(c.trim()))
      : [Number(q.correct)];
    declaration =
      `<qti-response-declaration identifier="RESPONSE" cardinality="${many ? 'multiple' : 'single'}" base-type="identifier">` +
      `<qti-correct-response>${right.map((i) => `<qti-value>C${i}</qti-value>`).join('')}</qti-correct-response></qti-response-declaration>`;
    body =
      `<qti-choice-interaction response-identifier="RESPONSE" max-choices="${many ? 0 : 1}" min-choices="1" shuffle="false">` +
      `<qti-prompt>${x(q.question)}</qti-prompt>` +
      q.options
        .map(
          (o, i) =>
            `<qti-simple-choice identifier="C${i}">${x(o)}</qti-simple-choice>`,
        )
        .join('') +
      `</qti-choice-interaction>`;
    processing =
      `<qti-response-processing><qti-response-condition><qti-response-if><qti-match><qti-variable identifier="RESPONSE"/><qti-correct identifier="RESPONSE"/></qti-match>` +
      `<qti-set-outcome-value identifier="SCORE"><qti-base-value base-type="float">${points}</qti-base-value></qti-set-outcome-value></qti-response-if></qti-response-condition>${setFeedback}</qti-response-processing>`;
  }
  const title = q.question.replace(/\s+/g, ' ').slice(0, 80);
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<qti-assessment-item xmlns="${QTI3_NS}" identifier="${id}" title="${x(title)}" adaptive="false" time-dependent="false">` +
    declaration +
    outcomes +
    `<qti-item-body>${body}</qti-item-body>` +
    processing +
    modal +
    `</qti-assessment-item>\n`
  );
}

/** A QTI 3.0 content package: manifest, one test and one item file per question. */
export function exportFiles(
  quiz: { id: string; title: string },
  questions: ExportQuestion[],
): { name: string; data: string }[] {
  const items = questions.map((q) => ({
    id: `Q-${q.id}`,
    file: `items/Q-${q.id}.xml`,
    xml: itemXml(q),
  }));
  const test =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<qti-assessment-test xmlns="${QTI3_NS}" identifier="T-${quiz.id}" title="${x(quiz.title)}">` +
    `<qti-test-part identifier="P1" navigation-mode="nonlinear" submission-mode="simultaneous">` +
    `<qti-assessment-section identifier="S1" title="${x(quiz.title)}" visible="true">` +
    items
      .map(
        (i) =>
          `<qti-assessment-item-ref identifier="${i.id}" href="${i.file}"/>`,
      )
      .join('') +
    `</qti-assessment-section></qti-test-part></qti-assessment-test>\n`;
  const manifest =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<manifest xmlns="http://www.imsglobal.org/xsd/qti/qtiv3p0/imscp_v1p1" identifier="M-${quiz.id}">` +
    `<metadata><schema>QTI Package</schema><schemaversion>3.0.0</schemaversion></metadata><organizations/>` +
    `<resources><resource identifier="T-${quiz.id}" type="imsqti_test_xmlv3p0" href="assessment-test.xml"><file href="assessment-test.xml"/>${items
      .map((i) => `<dependency identifierref="${i.id}"/>`)
      .join('')}</resource>` +
    items
      .map(
        (i) =>
          `<resource identifier="${i.id}" type="imsqti_item_xmlv3p0" href="${i.file}"><file href="${i.file}"/></resource>`,
      )
      .join('') +
    `</resources></manifest>\n`;
  return [
    { name: 'imsmanifest.xml', data: manifest },
    { name: 'assessment-test.xml', data: test },
    ...items.map((i) => ({ name: i.file, data: i.xml })),
  ];
}

// ── Import ────────────────────────────────────────────────────────────────────

/** Element and attribute names in QTI 3.0 (kebab case, qti- prefix) or QTI 2.1 (camel case). */
const camel = (kebab: string) =>
  kebab.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const names = (kebab: string) => [`qti-${kebab}`, camel(kebab)];

const STOP = ['prompt', 'simple-choice', 'item-body', 'modal-feedback']
  .flatMap(names)
  .map((n) => `*.${n}`);
const ARRAYS = new Set(
  [
    'response-declaration',
    'outcome-declaration',
    'value',
    'map-entry',
    'simple-choice',
    'modal-feedback',
    'assessment-item-ref',
  ]
    .flatMap(names)
    .concat(['resource']),
);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  processEntities: false,
  htmlEntities: false,
  ignoreDeclaration: true,
  ignorePiTags: true,
  parseTagValue: false,
  parseAttributeValue: false,
  stopNodes: STOP,
  isArray: (name) => ARRAYS.has(name),
});

type Node = Record<string, unknown>;

export function parseQtiXml(xml: string): Node {
  if (/<!DOCTYPE/i.test(xml.slice(0, 4096)) || /<!ENTITY/i.test(xml)) {
    throw new QtiError(
      'XML_DTD',
      'XML with a DOCTYPE or entities is not accepted.',
    );
  }
  try {
    return parser.parse(xml) as Node;
  } catch (err) {
    throw new QtiError(
      'BAD_XML',
      `The XML cannot be read: ${(err as Error).message}`,
    );
  }
}

const obj = (v: unknown): Node | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Node) : null;
const list = (v: unknown): unknown[] =>
  Array.isArray(v) ? v : v === undefined ? [] : [v];
const child = (n: Node | null, kebab: string): unknown => {
  for (const k of names(kebab)) if (n && n[k] !== undefined) return n[k];
  return undefined;
};
const attr = (n: Node | null, kebab: string): string | null => {
  for (const k of [kebab, camel(kebab)]) {
    const v = n?.[`@_${k}`];
    if (typeof v === 'string') return v.trim();
  }
  return null;
};
const raw = (v: unknown): string => {
  if (typeof v === 'string') return v;
  const o = obj(v);
  return o && typeof o['#text'] === 'string' ? o['#text'] : '';
};

/** Plain text from QTI markup: tags dropped, the five XML entities and character references decoded. */
export function plainText(markup: string): string {
  return markup
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(
      /&(lt|gt|amp|quot|apos|#\d{1,7}|#x[0-9a-f]{1,6});/gi,
      (m, e: string) => {
        const map: Record<string, string> = {
          lt: '<',
          gt: '>',
          amp: '&',
          quot: '"',
          apos: "'",
        };
        if (map[e.toLowerCase()]) return map[e.toLowerCase()];
        const code =
          e[1] === 'x' || e[1] === 'X'
            ? parseInt(e.slice(2), 16)
            : parseInt(e.slice(1), 10);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
      },
    )
    .split('\n')
    .map((l) => l.replace(/[ \t\r\f\v]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

const INTERACTION =
  /<(?:qti-)?([a-z]+(?:-[a-z]+)*|[a-z]+[A-Za-z]*)(?:-interaction|Interaction)\b/g;

/** Reads one assessment item into an Axumia question, or explains why it cannot. */
export function parseItem(xml: string, file: string): QtiQuestion | QtiSkipped {
  let doc: Node;
  try {
    doc = parseQtiXml(xml);
  } catch (err) {
    return { file, identifier: null, reason: (err as Error).message };
  }
  const item = obj(child(doc, 'assessment-item'));
  if (!item)
    return { file, identifier: null, reason: 'Not an assessment item.' };
  const identifier = attr(item, 'identifier');
  const skip = (reason: string): QtiSkipped => ({ file, identifier, reason });

  const bodyRaw = raw(child(item, 'item-body'));
  const kinds = [...bodyRaw.matchAll(INTERACTION)].map((m) =>
    m[1].replace(/([A-Z])/g, '-$1').toLowerCase(),
  );
  if (kinds.length === 0) return skip('The item has no interaction.');
  if (kinds.length > 1)
    return skip('Items with more than one interaction are not supported.');
  const kind = kinds[0];
  if (kind !== 'choice' && kind !== 'text-entry')
    return skip(`${kind} interactions are not supported.`);

  const responses = list(child(item, 'response-declaration')).map(obj);
  const response =
    responses.find((r) => attr(r, 'identifier') === 'RESPONSE') ??
    responses[0] ??
    null;
  const correctValues = list(
    child(obj(child(response, 'correct-response')), 'value'),
  ).map((v) => plainText(raw(v)));
  const maxScore = list(child(item, 'outcome-declaration'))
    .map(obj)
    .find((o) => attr(o, 'identifier') === 'MAXSCORE');
  const maxScoreValue = Number(
    plainText(
      raw(
        list(child(obj(child(maxScore ?? null, 'default-value')), 'value'))[0],
      ),
    ),
  );
  const feedback = list(child(item, 'modal-feedback'))
    .map((f) => plainText(raw(f)))
    .filter(Boolean)
    .join('\n');

  let question: QtiQuestion;
  if (kind === 'choice') {
    const inner = parseQtiXml(`<b>${bodyRaw}</b>`);
    const interaction = obj(child(obj(inner.b), 'choice-interaction'));
    if (!interaction)
      return skip('The choice interaction must be directly in the item body.');
    const max = attr(interaction, 'max-choices');
    const cardinality = attr(response, 'cardinality');
    if (cardinality === 'ordered') {
      return skip('Ordering questions are not supported.');
    }
    // Several answers allowed: imported as "choose all that apply"
    const many = (max !== null && max !== '1') || cardinality === 'multiple';
    const choices = list(child(interaction, 'simple-choice')).map((c) => ({
      id: attr(obj(c), 'identifier'),
      label: plainText(raw(c)).replace(/\n/g, ' '),
    }));
    if (choices.length < 2 || choices.length > LIMITS.options) {
      return skip(`A choice question needs 2 to ${LIMITS.options} choices.`);
    }
    const indexes = correctValues.map((v) =>
      choices.findIndex((c) => c.id === v),
    );
    if (many) {
      if (!indexes.length || indexes.some((i) => i < 0))
        return skip('The item has no correct choices.');
    } else if (correctValues.length !== 1 || indexes[0] < 0) {
      return skip('The item has no single correct choice.');
    }
    const index = indexes[0];
    const prompt = plainText(raw(child(interaction, 'prompt')));
    const lead = plainText(
      bodyRaw.replace(
        /<(qti-choice-interaction|choiceInteraction)\b[\s\S]*<\/\1>/,
        '',
      ),
    );
    const text = [lead, prompt].filter(Boolean).join('\n');
    const labels = choices.map((c) => c.label.slice(0, LIMITS.option));
    const isTrueFalse =
      labels.length === 2 &&
      labels.map((l) => l.toLowerCase()).join('|') ===
        TRUE_FALSE_OPTIONS.map((l) => l.toLowerCase()).join('|');
    question = {
      question: text,
      type: many
        ? 'multiple_select'
        : isTrueFalse
          ? 'true_false'
          : 'multiple_choice',
      options: isTrueFalse && !many ? [...TRUE_FALSE_OPTIONS] : labels,
      correct: many
        ? [...new Set(indexes)].sort((a, b) => a - b).join(',')
        : String(index),
      accepted_answers: [],
      explanation: feedback || null,
      points: 1,
    };
  } else {
    const mapped = list(child(obj(child(response, 'mapping')), 'map-entry'))
      .map(obj)
      .filter((e) => Number(attr(e, 'mapped-value') ?? '0') > 0)
      .map((e) => attr(e, 'map-key') ?? '');
    const answers = [...correctValues, ...mapped]
      .map((a) => a.trim())
      .filter((a, i, all) => a && all.indexOf(a) === i)
      .slice(0, LIMITS.answers);
    if (answers.length === 0)
      return skip('The text question has no accepted answer.');
    question = {
      question: dropLoneBlanks(
        plainText(
          bodyRaw.replace(
            /<(qti-text-entry-interaction|textEntryInteraction)\b[^>]*\/?>/g,
            ' ____ ',
          ),
        ),
      ),
      type: 'text',
      options: [],
      correct: answers[0],
      accepted_answers: answers.slice(1),
      explanation: feedback || null,
      points: 1,
    };
  }
  if (!question.question) return skip('The item has no question text.');
  question.question = question.question.slice(0, LIMITS.text);
  if (question.explanation)
    question.explanation = question.explanation.slice(0, LIMITS.text);
  if (Number.isFinite(maxScoreValue) && maxScoreValue >= 1)
    question.points = Math.min(Math.round(maxScoreValue), 100);
  return question;
}

/** A text-entry box alone on its line adds nothing to the question; one inside a sentence marks the gap. */
const dropLoneBlanks = (text: string) =>
  text
    .split('\n')
    .filter((l) => l !== '____')
    .join('\n');

const isSkip = (v: QtiQuestion | QtiSkipped): v is QtiSkipped => 'reason' in v;

/**
 * Reads a QTI package (or a single item file). Items are taken in the test's order when the
 * package has a test, else in manifest order, else by file name.
 */
export function importFiles(texts: Map<string, string>): {
  questions: QtiQuestion[];
  skipped: QtiSkipped[];
} {
  const byLower = new Map(
    [...texts].map(([p, v]) => [p.toLowerCase(), { p, v }]),
  );
  const order: string[] = [];
  const push = (href: string | null, base = '') => {
    if (!href) return;
    const path = normalise(base + href);
    if (
      path &&
      byLower.has(path.toLowerCase()) &&
      !order.includes(byLower.get(path.toLowerCase())!.p)
    ) {
      order.push(byLower.get(path.toLowerCase())!.p);
    }
  };
  const manifestXml = byLower.get('imsmanifest.xml')?.v;
  if (manifestXml) {
    const manifest = obj(parseQtiXml(manifestXml).manifest);
    const resources = list(obj(manifest?.resources)?.resource).map(obj);
    for (const r of resources.filter((r) =>
      /test/.test(attr(r, 'type') ?? ''),
    )) {
      const href = attr(r, 'href');
      const testXml = href
        ? byLower.get(normalise(href).toLowerCase())?.v
        : undefined;
      if (!testXml || !href) continue;
      const base = href.includes('/')
        ? href.slice(0, href.lastIndexOf('/') + 1)
        : '';
      const refs: string[] = [];
      const collect = (n: unknown) => {
        if (Array.isArray(n)) return n.forEach(collect);
        const o = obj(n);
        if (!o) return;
        for (const [k, v] of Object.entries(o)) {
          if (k === 'qti-assessment-item-ref' || k === 'assessmentItemRef') {
            list(v).forEach((ref) => refs.push(attr(obj(ref), 'href') ?? ''));
          } else if (!k.startsWith('@_')) collect(v);
        }
      };
      collect(parseQtiXml(testXml));
      refs.forEach((h) => push(h, base));
    }
    for (const r of resources.filter((r) => /item/.test(attr(r, 'type') ?? '')))
      push(attr(r, 'href'));
  } else {
    [...texts.keys()]
      .filter((p) => p.toLowerCase().endsWith('.xml'))
      .sort()
      .forEach((p) => push(p));
  }
  if (order.length === 0)
    throw new QtiError('NO_ITEMS', 'No QTI assessment items were found.');
  if (order.length > LIMITS.items)
    throw new QtiError(
      'TOO_MANY_ITEMS',
      `A file can hold at most ${LIMITS.items} questions.`,
    );
  const questions: QtiQuestion[] = [];
  const skipped: QtiSkipped[] = [];
  for (const path of order) {
    const out = parseItem(texts.get(path)!, path);
    if (isSkip(out)) skipped.push(out);
    else questions.push(out);
  }
  return { questions, skipped };
}

function normalise(href: string): string {
  const out: string[] = [];
  for (const seg of href.split('#')[0].split('?')[0].split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') out.pop();
    else {
      try {
        out.push(decodeURIComponent(seg));
      } catch {
        out.push(seg);
      }
    }
  }
  return out.join('/');
}
