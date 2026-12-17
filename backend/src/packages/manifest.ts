import { XMLParser } from 'fast-xml-parser';
import { PackageError } from './zip-reader';

export type PackageKind = 'scorm12' | 'scorm2004' | 'cmi5';
export const MOVE_ON = [
  'Completed',
  'Passed',
  'CompletedAndPassed',
  'CompletedOrPassed',
  'NotApplicable',
] as const;
export type MoveOn = (typeof MOVE_ON)[number];

export interface PackageManifest {
  kind: PackageKind;
  title: string;
  /** Path of the file to open, inside the package, without query or fragment. */
  launchPath: string;
  /** Query string to add to the launch (SCORM item parameters, or the file's own query). */
  launchQuery: string;
  /** cmi5: the AU's IRI; SCORM: the item identifier. */
  activityId: string | null;
  /** cmi5 launchParameters, passed to the AU in LMS.LaunchData. */
  launchParameters: string | null;
  moveOn: MoveOn | null;
  /** 0..1 */
  masteryScore: number | null;
  /** cmi5: true when the AU asks to open in its own window. */
  ownWindow: boolean;
  /** How many launchable units the package has; only the first is used. */
  unitCount: number;
}

const ARRAYS = new Set([
  'au',
  'block',
  'langstring',
  'organization',
  'item',
  'resource',
  'file',
]);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  // No entity expansion at all (billion laughs) and no DTD processing (XXE).
  processEntities: false,
  htmlEntities: false,
  ignoreDeclaration: true,
  ignorePiTags: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (name) => ARRAYS.has(name),
});

type Node = Record<string, unknown>;

/** Parses untrusted XML with DTDs and entities refused. */
export function parseXml(xml: string): Node {
  const head = xml.slice(0, 4096);
  if (/<!DOCTYPE/i.test(head) || /<!ENTITY/i.test(xml)) {
    throw new PackageError(
      'XML_DTD',
      'XML with a DOCTYPE or entities is not accepted.',
    );
  }
  try {
    return parser.parse(xml) as Node;
  } catch (err) {
    throw new PackageError(
      'BAD_XML',
      `The XML cannot be read: ${(err as Error).message}`,
    );
  }
}

const obj = (v: unknown): Node | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Node) : null;
const arr = (v: unknown): Node[] =>
  (Array.isArray(v) ? v : v === undefined ? [] : [v]).filter(
    (x): x is Node => !!x && typeof x === 'object',
  );
export const text = (v: unknown): string => {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number') return String(v);
  const o = obj(v);
  if (o && typeof o['#text'] === 'string') return o['#text'].trim();
  return '';
};
const attr = (n: Node | null, name: string): string | null => {
  const v = n?.[`@_${name}`];
  return typeof v === 'string' ? v.trim() : null;
};

/** The first English langstring, else the first one. */
function langString(v: unknown): string {
  const list = arr(obj(v)?.langstring);
  const en = list.find((l) =>
    (attr(l, 'lang') ?? '').toLowerCase().startsWith('en'),
  );
  return text(en ?? list[0] ?? v);
}

/**
 * Joins a package-relative base and href, then splits off the query. Refuses absolute URLs and
 * paths that leave the package: packages are served only from their own files.
 */
export function resolveLaunch(
  base: string,
  href: string,
): { path: string; query: string } {
  const raw = (base + href).trim();
  if (
    !raw ||
    /^[a-z][a-z0-9+.-]*:/i.test(raw) ||
    raw.startsWith('//') ||
    raw.startsWith('/')
  ) {
    throw new PackageError(
      'EXTERNAL_LAUNCH',
      'The launch file must be inside the package, not a web address.',
    );
  }
  const hashless = raw.split('#')[0];
  const q = hashless.indexOf('?');
  const pathPart = q >= 0 ? hashless.slice(0, q) : hashless;
  const query = q >= 0 ? hashless.slice(q + 1) : '';
  const out: string[] = [];
  for (const seg of pathPart.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (!out.length)
        throw new PackageError(
          'UNSAFE_PATH',
          'The launch path leaves the package.',
        );
      out.pop();
    } else {
      let decoded = seg;
      try {
        decoded = decodeURIComponent(seg);
      } catch {
        /* keep as written */
      }
      out.push(decoded);
    }
  }
  if (!out.length)
    throw new PackageError('NO_LAUNCH', 'The manifest names no launch file.');
  return { path: out.join('/'), query };
}

function clampScore(v: number): number | null {
  return Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
}

/** cmi5 course structure (cmi5.xml). */
export function parseCmi5(xml: string): PackageManifest {
  const root = obj(parseXml(xml).courseStructure);
  if (!root)
    throw new PackageError('BAD_MANIFEST', 'cmi5.xml has no courseStructure.');
  const aus: Node[] = [];
  const collect = (n: Node) => {
    aus.push(...arr(n.au));
    for (const b of arr(n.block)) collect(b);
  };
  collect(root);
  const au = aus[0];
  if (!au)
    throw new PackageError('NO_LAUNCH', 'cmi5.xml has no assignable unit.');
  const id = attr(au, 'id');
  if (!id || !/^[a-z][a-z0-9+.-]*:/i.test(id)) {
    throw new PackageError(
      'BAD_MANIFEST',
      'The assignable unit needs an IRI id.',
    );
  }
  const moveOnRaw = attr(au, 'moveOn') ?? 'NotApplicable';
  const moveOn = (MOVE_ON as readonly string[]).includes(moveOnRaw)
    ? (moveOnRaw as MoveOn)
    : null;
  if (!moveOn)
    throw new PackageError(
      'BAD_MANIFEST',
      `Unknown moveOn value "${moveOnRaw}".`,
    );
  const mastery = attr(au, 'masteryScore');
  const launch = resolveLaunch('', text(au.url));
  const params = text(au.launchParameters);
  return {
    kind: 'cmi5',
    title: (
      langString(au.title) ||
      langString(obj(root.course)?.title) ||
      'Package'
    ).slice(0, 300),
    launchPath: launch.path,
    launchQuery: launch.query,
    activityId: id.slice(0, 1000),
    launchParameters: params ? params.slice(0, 4000) : null,
    moveOn,
    masteryScore: mastery === null ? null : clampScore(Number(mastery)),
    ownWindow: attr(au, 'launchMethod') === 'OwnWindow',
    unitCount: aus.length,
  };
}

/** SCORM 1.2 and 2004 (imsmanifest.xml): the first launchable item of the default organization. */
export function parseScorm(xml: string): PackageManifest {
  const manifest = obj(parseXml(xml).manifest);
  if (!manifest)
    throw new PackageError(
      'BAD_MANIFEST',
      'imsmanifest.xml has no manifest element.',
    );
  const version = text(obj(manifest.metadata)?.schemaversion);
  const kind: PackageKind = version === '1.2' ? 'scorm12' : 'scorm2004';

  const orgs = obj(manifest.organizations);
  const orgList = arr(orgs?.organization);
  const def = attr(orgs, 'default');
  const org = orgList.find((o) => attr(o, 'identifier') === def) ?? orgList[0];
  if (!org)
    throw new PackageError('NO_LAUNCH', 'imsmanifest.xml has no organization.');

  const items: Node[] = [];
  const walk = (n: Node) => {
    for (const item of arr(n.item)) {
      if (attr(item, 'identifierref') && attr(item, 'isvisible') !== 'false')
        items.push(item);
      walk(item);
    }
  };
  walk(org);
  const item = items[0];
  if (!item)
    throw new PackageError(
      'NO_LAUNCH',
      'imsmanifest.xml has no launchable item.',
    );

  const resources = obj(manifest.resources);
  const ref = attr(item, 'identifierref');
  const resource = arr(resources?.resource).find(
    (r) => attr(r, 'identifier') === ref,
  );
  const href = attr(resource ?? null, 'href');
  if (!resource || !href) {
    throw new PackageError(
      'NO_LAUNCH',
      `The item's resource ${ref ?? ''} has no launch file.`,
    );
  }
  const base =
    (attr(manifest, 'base') ?? '') +
    (attr(resources, 'base') ?? '') +
    (attr(resource, 'base') ?? '');
  const launch = resolveLaunch(base, href);
  let query = launch.query;
  const parameters = attr(item, 'parameters');
  if (parameters) {
    const p = parameters.replace(/^[?&]+/, '');
    query = query ? `${query}&${p}` : p;
  }

  let masteryScore: number | null = null;
  const ms12 = text(item.masteryscore);
  if (kind === 'scorm12' && ms12) masteryScore = clampScore(Number(ms12) / 100);
  if (kind === 'scorm2004') {
    const objectives = obj(obj(item.sequencing)?.objectives);
    const primary = obj(objectives?.primaryObjective);
    if (attr(primary, 'satisfiedByMeasure') === 'true') {
      const min = text(primary?.minNormalizedMeasure);
      if (min) masteryScore = clampScore(Number(min));
    }
  }

  return {
    kind,
    title: (text(item.title) || text(org.title) || 'Package').slice(0, 300),
    launchPath: launch.path,
    launchQuery: query.slice(0, 2000),
    activityId: attr(item, 'identifier'),
    launchParameters: null,
    moveOn: null,
    masteryScore,
    ownWindow: false,
    unitCount: items.length,
  };
}

/** Picks the manifest by file name: cmi5.xml wins over imsmanifest.xml. */
export function readManifest(texts: Map<string, string>): PackageManifest {
  const find = (name: string) =>
    [...texts.entries()].find(([p]) => p.toLowerCase() === name)?.[1];
  const cmi5 = find('cmi5.xml');
  if (cmi5 !== undefined) return parseCmi5(cmi5);
  const scorm = find('imsmanifest.xml');
  if (scorm !== undefined) return parseScorm(scorm);
  throw new PackageError(
    'NO_MANIFEST',
    'This zip is not a SCORM or cmi5 package: it has no imsmanifest.xml or cmi5.xml at the top level.',
  );
}
