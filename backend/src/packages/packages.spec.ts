import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Readable } from 'stream';
import {
  parseCmi5,
  parseScorm,
  readManifest,
  resolveLaunch,
  parseXml,
} from './manifest';
import { listZip, extractZip, safeEntryPath, PackageError } from './zip-reader';
import {
  moveOnSatisfied,
  parseIsoDuration,
  parseTimespan,
  sanitizeCmi,
  scormOutcome,
  contentTypeFor,
} from './runtime';
import { parseRange } from './package-store.service';
import { makeZip, TestEntry } from './testing/zip-writer';

const dir = mkdtempSync(join(tmpdir(), 'pkg-spec-'));
let n = 0;
function zipFile(entries: TestEntry[]): string {
  const p = join(dir, `t${n++}.zip`);
  writeFileSync(p, makeZip(entries));
  return p;
}
async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'NONE';
  } catch (e) {
    return e instanceof PackageError ? e.code : `OTHER:${(e as Error).message}`;
  }
}

const SCORM12 = `<?xml version="1.0"?>
<manifest identifier="m1" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="org1">
    <organization identifier="org1"><title>Safety course</title>
      <item identifier="i1" identifierref="r1" parameters="?lang=am"><title>Fire safety</title><adlcp:masteryscore>80</adlcp:masteryscore></item>
      <item identifier="i2" identifierref="r2"><title>Second</title></item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="r1" type="webcontent" adlcp:scormtype="sco" xml:base="content/" href="index.html?start=1"><file href="content/index.html"/></resource>
    <resource identifier="r2" type="webcontent" href="two.html"/>
  </resources>
</manifest>`;

const SCORM2004 = `<manifest identifier="m2" xmlns="http://www.imsglobal.org/xsd/imscp_v1p1" xmlns:imsss="http://www.imsglobal.org/xsd/imsss">
  <metadata><schemaversion>2004 4th Edition</schemaversion></metadata>
  <organizations default="o"><organization identifier="o"><title>Org</title>
    <item identifier="it" identifierref="res"><title>Lesson</title>
      <imsss:sequencing><imsss:objectives><imsss:primaryObjective satisfiedByMeasure="true"><imsss:minNormalizedMeasure>0.7</imsss:minNormalizedMeasure></imsss:primaryObjective></imsss:objectives></imsss:sequencing>
    </item></organization></organizations>
  <resources><resource identifier="res" href="shared/launch.html"/></resources>
</manifest>`;

const CMI5 = `<courseStructure xmlns="https://w3id.org/xapi/profiles/cmi5/v1/CourseStructure.xsd">
  <course id="https://example.org/course/1"><title><langstring lang="am-ET">ኮርስ</langstring><langstring lang="en-US">Course</langstring></title></course>
  <block id="https://example.org/block/1"><title><langstring lang="en-US">Block</langstring></title>
    <au id="https://example.org/au/1" moveOn="CompletedAndPassed" masteryScore="0.8" launchMethod="AnyWindow">
      <title><langstring lang="en-US">Unit one</langstring></title>
      <url>au/index.html</url>
      <launchParameters>{"mode":"exam"}</launchParameters>
    </au>
  </block>
</courseStructure>`;

describe('package manifests', () => {
  it('reads SCORM 1.2: first item, xml:base, parameters and mastery score', () => {
    const m = parseScorm(SCORM12);
    expect(m).toMatchObject({
      kind: 'scorm12',
      title: 'Fire safety',
      launchPath: 'content/index.html',
      launchQuery: 'start=1&lang=am',
      activityId: 'i1',
      masteryScore: 0.8,
      unitCount: 2,
    });
  });

  it('reads SCORM 2004 with a measure-based mastery score', () => {
    expect(parseScorm(SCORM2004)).toMatchObject({
      kind: 'scorm2004',
      launchPath: 'shared/launch.html',
      masteryScore: 0.7,
    });
  });

  it('reads cmi5: the first AU inside blocks, moveOn and launch parameters', () => {
    expect(parseCmi5(CMI5)).toMatchObject({
      kind: 'cmi5',
      title: 'Unit one',
      launchPath: 'au/index.html',
      activityId: 'https://example.org/au/1',
      moveOn: 'CompletedAndPassed',
      masteryScore: 0.8,
      launchParameters: '{"mode":"exam"}',
      ownWindow: false,
    });
  });

  it('prefers cmi5.xml and explains a zip with no manifest', () => {
    expect(
      readManifest(
        new Map([
          ['imsmanifest.xml', SCORM12],
          ['cmi5.xml', CMI5],
        ]),
      ).kind,
    ).toBe('cmi5');
    expect(() => readManifest(new Map())).toThrow(
      /not a SCORM or cmi5 package/,
    );
  });

  it('refuses XML with a DOCTYPE or entities (XXE, billion laughs)', () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE m [<!ENTITY x SYSTEM "file:///etc/passwd">]><manifest>&x;</manifest>`;
    expect(() => parseXml(xxe)).toThrow(PackageError);
    expect(() => parseScorm(xxe)).toThrow(/DOCTYPE/);
  });

  it('refuses launch files outside the package', () => {
    expect(() => resolveLaunch('', 'https://evil.example/x.html')).toThrow(
      /inside the package/,
    );
    expect(() => resolveLaunch('', '//evil.example/x.html')).toThrow();
    expect(() => resolveLaunch('', '/etc/passwd')).toThrow();
    expect(() => resolveLaunch('a/', '../../x.html')).toThrow(
      /leaves the package/,
    );
    expect(resolveLaunch('a/b/', '../c%20d.html#top')).toEqual({
      path: 'a/c d.html',
      query: '',
    });
    expect(() =>
      parseCmi5(CMI5.replace('au/index.html', 'javascript:alert(1)')),
    ).toThrow();
  });

  it('refuses an unknown moveOn and an AU without an IRI', () => {
    expect(() =>
      parseCmi5(CMI5.replace('CompletedAndPassed', 'Whenever')),
    ).toThrow(/moveOn/);
    expect(() =>
      parseCmi5(CMI5.replace('id="https://example.org/au/1"', 'id="au1"')),
    ).toThrow(/IRI/);
  });
});

describe('zip safety', () => {
  it.each([
    '../x',
    'a/../../x',
    '/etc/passwd',
    'C:/x',
    'a\\b',
    'a//b',
    './a',
    'a\u0000b',
  ])('refuses the name %j', (name) => expect(safeEntryPath(name)).toBeNull());

  it('accepts ordinary names and directories', () => {
    expect(safeEntryPath('content/index.html')).toBe('content/index.html');
    expect(safeEntryPath('content/')).toBe('content/');
    expect(safeEntryPath('ፋይል/ገጽ.html')).toBe('ፋይል/ገጽ.html');
  });

  it('lists files and reads the manifest', async () => {
    const p = zipFile([
      { name: 'imsmanifest.xml', data: SCORM12 },
      { name: 'content/', data: '' },
      { name: 'content/index.html', data: '<html></html>' },
    ]);
    const list = await listZip(p, ['imsmanifest.xml', 'cmi5.xml']);
    expect(list.files.map((f) => f.path)).toEqual([
      'imsmanifest.xml',
      'content/index.html',
    ]);
    expect(list.texts.get('imsmanifest.xml')).toContain('schemaversion');
    expect(list.totalBytes).toBe(SCORM12.length + 13);

    const stored: Record<string, string> = {};
    await extractZip(p, async (path: string, body: Readable) => {
      const chunks: Buffer[] = [];
      for await (const c of body) chunks.push(c as Buffer);
      stored[path] = Buffer.concat(chunks).toString();
    });
    expect(stored['content/index.html']).toBe('<html></html>');
  });

  it('refuses traversal, links, duplicates and non-zips', async () => {
    expect(
      await codeOf(listZip(zipFile([{ name: '../evil.html', data: 'x' }]), [])),
    ).toBe('BAD_ZIP');
    expect(
      await codeOf(listZip(zipFile([{ name: 'a/../../evil', data: 'x' }]), [])),
    ).toMatch(/BAD_ZIP|UNSAFE_PATH/);
    expect(
      await codeOf(
        listZip(
          zipFile([{ name: 'link', data: '/etc/passwd', mode: 0o120777 }]),
          [],
        ),
      ),
    ).toBe('LINK_NOT_ALLOWED');
    expect(
      await codeOf(
        listZip(
          zipFile([
            { name: 'Index.html', data: 'a' },
            { name: 'index.html', data: 'b' },
          ]),
          [],
        ),
      ),
    ).toBe('DUPLICATE_FILE');
    const notZip = join(dir, 'not.zip');
    writeFileSync(notZip, 'hello');
    expect(await codeOf(listZip(notZip, []))).toBe('BAD_ZIP');
  });
});

describe('SCORM and cmi5 run-time', () => {
  it('keeps only known CMI keys within their limits', () => {
    const out = sanitizeCmi('scorm12', {
      'cmi.core.lesson_status': 'completed',
      'cmi.suspend_data': 'x'.repeat(5000),
      'cmi.core.student_id': 'forged',
      __proto__: { polluted: true },
    });
    expect(Object.keys(out).sort()).toEqual([
      'cmi.core.lesson_status',
      'cmi.suspend_data',
    ]);
    expect(out['cmi.suspend_data']).toHaveLength(4096);
  });

  it('reads SCORM 1.2 status, applying the mastery score', () => {
    expect(
      scormOutcome('scorm12', { 'cmi.core.lesson_status': 'completed' }, null),
    ).toMatchObject({
      completion: 'completed',
      success: 'unknown',
      done: true,
    });
    const failed = scormOutcome(
      'scorm12',
      {
        'cmi.core.lesson_status': 'completed',
        'cmi.core.score.raw': '60',
        'cmi.core.session_time': '00:10:30.5',
      },
      0.8,
    );
    expect(failed).toMatchObject({
      success: 'failed',
      done: false,
      scoreScaled: 0.6,
      sessionSeconds: 630.5,
    });
    expect(
      scormOutcome(
        'scorm12',
        { 'cmi.core.lesson_status': 'incomplete', 'cmi.core.score.raw': '90' },
        0.8,
      ).done,
    ).toBe(true);
  });

  it('reads SCORM 2004 completion and success separately', () => {
    expect(
      scormOutcome(
        'scorm2004',
        {
          'cmi.completion_status': 'incomplete',
          'cmi.success_status': 'passed',
          'cmi.score.scaled': '0.9',
        },
        null,
      ),
    ).toMatchObject({ done: true, scoreScaled: 0.9 });
    expect(
      scormOutcome('scorm2004', { 'cmi.progress_measure': '1' }, null)
        .completion,
    ).toBe('completed');
    expect(
      scormOutcome(
        'scorm2004',
        { 'cmi.completion_status': 'bogus', 'cmi.session_time': 'PT1M30S' },
        null,
      ),
    ).toMatchObject({
      completion: 'unknown',
      sessionSeconds: 90,
      done: false,
    });
  });

  it('parses SCORM time formats', () => {
    expect(parseTimespan('0001:02:03')).toBe(3723);
    expect(parseTimespan('1:2:3')).toBeNull();
    expect(parseIsoDuration('PT1H0M0.5S')).toBe(3600.5);
    expect(parseIsoDuration('P1DT2H')).toBe(93600);
    expect(parseIsoDuration('PT')).toBeNull();
    expect(parseIsoDuration('1H')).toBeNull();
  });

  it('follows cmi5 moveOn', () => {
    expect(moveOnSatisfied('Completed', true, false)).toBe(true);
    expect(moveOnSatisfied('Passed', true, false)).toBe(false);
    expect(moveOnSatisfied('CompletedAndPassed', true, false)).toBe(false);
    expect(moveOnSatisfied('CompletedOrPassed', false, true)).toBe(true);
    expect(moveOnSatisfied('NotApplicable', false, false)).toBe(true);
  });

  it('serves known types and byte ranges', () => {
    expect(contentTypeFor('a/b.HTML')).toBe('text/html; charset=utf-8');
    expect(contentTypeFor('x.exe')).toBe('application/octet-stream');
    expect(parseRange('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 });
    expect(parseRange('bytes=900-', 1000)).toEqual({ start: 900, end: 999 });
    expect(parseRange('bytes=-100', 1000)).toEqual({ start: 900, end: 999 });
    expect(parseRange('bytes=2000-', 1000)).toBeNull();
    expect(parseRange('bytes=0-1,5-6', 1000)).toBeNull();
  });
});
