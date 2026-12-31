import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { listZip } from '../packages/zip-reader';
import { makeZip } from '../packages/zip-writer';
import {
  exportFiles,
  importFiles,
  itemXml,
  parseItem,
  plainText,
  QtiError,
  QtiQuestion,
} from './qti';

const questions = [
  {
    id: 'a1',
    question: 'Which planet is largest?',
    type: 'multiple_choice' as const,
    options: ['Mars', 'Jupiter', 'Venus & <Earth>'],
    correct: '1',
    accepted_answers: [],
    explanation: 'Jupiter is the largest.',
    points: 2,
  },
  {
    id: 'b2',
    question: 'The sun is a star.',
    type: 'true_false' as const,
    options: ['True', 'False'],
    correct: '0',
    accepted_answers: [],
    explanation: null,
    points: 1,
  },
  {
    id: 'c3',
    question: 'Capital of Ethiopia?',
    type: 'text' as const,
    options: [],
    correct: 'Addis Ababa',
    accepted_answers: ['Addis Abeba', 'Finfinne'],
    explanation: null,
    points: 3,
  },
  {
    id: 'd4',
    question: 'Which are planets?',
    type: 'multiple_select' as const,
    options: ['Pluto', 'Mars', 'The Moon', 'Venus'],
    correct: '1,3',
    accepted_answers: [],
    explanation: 'Pluto is a dwarf planet.',
    points: 2,
  },
];

const texts = (files: { name: string; data: string }[]) =>
  new Map(files.map((f) => [f.name, f.data]));

const strip = ({ ...q }: (typeof questions)[number]): QtiQuestion => {
  const { id: _id, ...rest } = q;
  return rest;
};

describe('QTI 3.0 export', () => {
  it('writes a manifest, a test and one namespaced item per question', () => {
    const files = exportFiles({ id: 'q1', title: 'Space & time' }, questions);
    expect(files.map((f) => f.name)).toEqual([
      'imsmanifest.xml',
      'assessment-test.xml',
      'items/Q-a1.xml',
      'items/Q-b2.xml',
      'items/Q-c3.xml',
      'items/Q-d4.xml',
    ]);
    expect(files[0].data).toContain('type="imsqti_test_xmlv3p0"');
    expect(files[0].data).toContain('type="imsqti_item_xmlv3p0"');
    expect(files[1].data).toContain('title="Space &amp; time"');
    expect(files[2].data).toContain(
      'xmlns="http://www.imsglobal.org/xsd/imsqtiasi_v3p0"',
    );
  });

  it('escapes markup in question text and options', () => {
    const xml = itemXml(questions[0]);
    expect(xml).toContain('Venus &amp; &lt;Earth&gt;');
    expect(xml).not.toContain('<Earth>');
  });

  it('writes response processing so other players can score it', () => {
    const choice = itemXml(questions[0]);
    expect(choice).toContain('<qti-value>C1</qti-value>');
    expect(choice).toContain('<qti-match>');
    const text = itemXml(questions[2]);
    expect(text).toContain('qti-text-entry-interaction');
    expect(text).toContain('map-key="Finfinne" mapped-value="3"');
    expect(text).toContain('<qti-map-response identifier="RESPONSE"/>');
    const many = itemXml(questions[3]);
    expect(many).toContain('cardinality="multiple"');
    expect(many).toContain(
      '<qti-value>C1</qti-value><qti-value>C3</qti-value>',
    );
    expect(many).toContain('max-choices="0"');
  });
});

describe('QTI round trip', () => {
  it('imports exactly what it exported, in order', () => {
    const files = exportFiles({ id: 'q1', title: 'Space' }, questions);
    const out = importFiles(texts(files));
    expect(out.skipped).toEqual([]);
    expect(out.questions).toEqual(questions.map(strip));
  });

  it('survives a real zip written and read back', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qti-'));
    const zipPath = join(dir, 'quiz.zip');
    const files = exportFiles({ id: 'q1', title: 'Space' }, questions);
    writeFileSync(
      zipPath,
      makeZip(
        files.map((f) => ({ name: f.name, data: Buffer.from(f.data) })),
        { deflate: true },
      ),
    );
    const listing = await listZip(zipPath, (p) => p.endsWith('.xml'));
    expect(importFiles(listing.texts).questions).toHaveLength(4);
  });

  it('follows the test order rather than the manifest order', () => {
    const files = exportFiles({ id: 'q1', title: 'Space' }, questions);
    const t = texts(files);
    const test = t.get('assessment-test.xml')!;
    const refs = test.match(/<qti-assessment-item-ref[^>]*\/>/g)!;
    t.set(
      'assessment-test.xml',
      test.replace(refs.join(''), [...refs].reverse().join('')),
    );
    const out = importFiles(t);
    expect(out.questions.map((q) => q.type)).toEqual([
      'multiple_select',
      'text',
      'true_false',
      'multiple_choice',
    ]);
  });
});

describe('QTI import', () => {
  const qti21Choice = `<?xml version="1.0"?>
<assessmentItem xmlns="http://www.imsglobal.org/xsd/imsqti_v2p1" identifier="i1" title="t">
  <responseDeclaration identifier="RESPONSE" cardinality="single" baseType="identifier">
    <correctResponse><value>B</value></correctResponse>
  </responseDeclaration>
  <outcomeDeclaration identifier="SCORE" cardinality="single" baseType="float"/>
  <itemBody>
    <p>Read carefully.</p>
    <choiceInteraction responseIdentifier="RESPONSE" maxChoices="1">
      <prompt>Pick <b>two</b> &amp; only two?</prompt>
      <simpleChoice identifier="A">One</simpleChoice>
      <simpleChoice identifier="B">Two</simpleChoice>
    </choiceInteraction>
  </itemBody>
  <modalFeedback outcomeIdentifier="FEEDBACK" identifier="X" showHide="show">Because 2.</modalFeedback>
</assessmentItem>`;

  it('reads QTI 2.1 camel-case items', () => {
    const q = parseItem(qti21Choice, 'i1.xml') as QtiQuestion;
    expect(q).toEqual({
      question: 'Read carefully.\nPick two & only two?',
      type: 'multiple_choice',
      options: ['One', 'Two'],
      correct: '1',
      accepted_answers: [],
      explanation: 'Because 2.',
      points: 1,
    });
  });

  it('reads a single item file without a manifest', () => {
    const out = importFiles(new Map([['item.xml', qti21Choice]]));
    expect(out.questions).toHaveLength(1);
  });

  it('detects true/false items whatever the case', () => {
    const xml = itemXml({
      ...questions[0],
      options: ['TRUE', 'false'],
      correct: '1',
    });
    const q = parseItem(xml, 'x.xml') as QtiQuestion;
    expect(q.type).toBe('true_false');
    expect(q.options).toEqual(['True', 'False']);
    expect(q.correct).toBe('1');
  });

  it('lists unsupported interactions back instead of guessing', () => {
    const xml = `<qti-assessment-item xmlns="http://www.imsglobal.org/xsd/imsqtiasi_v3p0" identifier="h1">
      <qti-item-body><qti-hotspot-interaction response-identifier="RESPONSE" max-choices="1"/></qti-item-body>
    </qti-assessment-item>`;
    expect(parseItem(xml, 'h1.xml')).toEqual({
      file: 'h1.xml',
      identifier: 'h1',
      reason: 'hotspot interactions are not supported.',
    });
  });

  it('reads multiple-answer choice questions as choose all that apply', () => {
    const xml = qti21Choice
      .replace('maxChoices="1"', 'maxChoices="2"')
      .replace(
        'cardinality="single" baseType="identifier"',
        'cardinality="multiple" baseType="identifier"',
      )
      .replace('<value>B</value>', '<value>B</value><value>A</value>');
    expect(parseItem(xml, 'i1.xml')).toMatchObject({
      type: 'multiple_select',
      options: ['One', 'Two'],
      correct: '0,1',
    });
  });

  it('refuses ordering questions', () => {
    const xml = qti21Choice.replace(
      'cardinality="single" baseType="identifier"',
      'cardinality="ordered" baseType="identifier"',
    );
    expect(parseItem(xml, 'i1.xml')).toMatchObject({
      reason: 'Ordering questions are not supported.',
    });
  });

  it('refuses a choice item whose correct answer is not a choice', () => {
    const xml = qti21Choice.replace('<value>B</value>', '<value>Z</value>');
    expect(parseItem(xml, 'i1.xml')).toMatchObject({
      reason: 'The item has no single correct choice.',
    });
  });

  it('refuses XML with a DOCTYPE or entities', () => {
    const xml = `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>${qti21Choice.slice(21)}`;
    expect(parseItem(xml, 'evil.xml')).toMatchObject({
      reason: 'XML with a DOCTYPE or entities is not accepted.',
    });
  });

  it('keeps a skipped item from stopping the rest', () => {
    const t = new Map([
      ['a.xml', qti21Choice],
      ['b.xml', '<not-qti/>'],
    ]);
    const out = importFiles(t);
    expect(out.questions).toHaveLength(1);
    expect(out.skipped).toEqual([
      { file: 'b.xml', identifier: null, reason: 'Not an assessment item.' },
    ]);
  });

  it('says when nothing is a QTI item', () => {
    expect(() => importFiles(new Map([['readme.txt', 'hi']]))).toThrow(
      QtiError,
    );
  });

  it('refuses more items than a quiz may hold', () => {
    const t = new Map<string, string>();
    for (let i = 0; i < 501; i++)
      t.set(`i${String(i).padStart(3, '0')}.xml`, qti21Choice);
    expect(() => importFiles(t)).toThrow('at most 500 questions');
  });

  it('decodes character references and drops tags in text', () => {
    expect(plainText('<p>A &#233; &#x1F600; &lt;b&gt;</p><p>B</p>')).toBe(
      'A é 😀 <b>\nB',
    );
  });
});
