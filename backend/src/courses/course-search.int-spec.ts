/**
 * Course search against a real PostgreSQL database (platform checklist part 4).
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 */
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CourseVersionsService } from '../learning/course-versions.service';
import { CoursesService } from './courses.service';
import { CacheService } from '../common/services/cache.service';
import { StorageService } from '../storage/storage.service';
import { SortOrder } from '../common/enums';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('Course search (database)', () => {
  let prisma: PrismaService;
  let courses: CoursesService;
  // A made-up word in every title keeps these courses apart from other tests' data.
  const tag = `zq${randomUUID()
    .replace(/[^a-f]/g, '')
    .slice(0, 8)}`;
  const ids: Record<string, string> = {};

  const search = (text: string, extra: Record<string, unknown> = {}) =>
    courses.findAll({
      search: text,
      page: 1,
      limit: 20,
      ...extra,
    } as never) as Promise<{
      data: Array<{ id: string; title: string }>;
      total: number;
      fuzzy?: boolean;
    }>;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const cache = {
      get: () => Promise.resolve(null),
      set: () => Promise.resolve(),
      delPattern: () => Promise.resolve(),
    } as unknown as CacheService;
    courses = new CoursesService(
      prisma,
      cache,
      {} as StorageService,
      new CourseVersionsService(prisma),
      { add: jest.fn().mockResolvedValue(undefined) } as never,
    );
    const user = await prisma.user.create({
      data: {
        id: randomUUID(),
        email: `search-${tag}@example.test`,
        role: 'instructor',
      },
    });
    const profile = await prisma.instructorProfile.create({
      data: {
        user_id: user.id,
        kyc_status: 'approved',
        is_active: true,
        hourly_rate: 0,
      },
    });
    const add = async (
      key: string,
      data: {
        title: string;
        description?: string;
        tags?: string[];
        price?: number;
        status?: string;
      },
    ) => {
      const c = await prisma.course.create({
        data: {
          instructor_id: profile.id,
          slug: `search-${tag}-${key}`,
          price: data.price ?? 0,
          status: data.status ?? 'published',
          title: data.title,
          description: data.description,
          tags: data.tags ?? [],
        },
      });
      ids[key] = c.id;
    };
    await add('pythonTitle', { title: `Python for beginners ${tag}` });
    await add('pythonDescription', {
      title: `Data analysis ${tag}`,
      description: 'We use Python and pandas throughout.',
      price: 900,
    });
    await add('learn', { title: `Learn accounting ${tag}`, tags: ['finance'] });
    await add('amharic', { title: `የአማርኛ ሰዋሰው ${tag}` });
    await add('draft', { title: `Python secrets ${tag}`, status: 'draft' });
  });

  afterAll(async () => {
    await prisma.course.deleteMany({
      where: { slug: { startsWith: `search-${tag}` } },
    });
    await prisma.$disconnect();
  });

  it('ranks a title match above a description match and hides drafts', async () => {
    const res = await search(`python ${tag}`);
    expect(res.data.map((c) => c.id)).toEqual([
      ids.pythonTitle,
      ids.pythonDescription,
    ]);
    expect(res.total).toBe(2);
    expect(res.fuzzy).toBe(false);
  });

  it('matches English word forms ("learning" finds "Learn")', async () => {
    const res = await search(`learning ${tag}`);
    expect(res.data.map((c) => c.id)).toEqual([ids.learn]);
  });

  it('matches an unfinished word while someone types', async () => {
    const res = await search(`pyth ${tag}`);
    expect(res.data.map((c) => c.id)).toContain(ids.pythonTitle);
  });

  it('finds Amharic words', async () => {
    const res = await search(`ሰዋሰው ${tag}`);
    expect(res.data.map((c) => c.id)).toEqual([ids.amharic]);
  });

  it('matches tags', async () => {
    const res = await search(`finance ${tag}`);
    expect(res.data.map((c) => c.id)).toEqual([ids.learn]);
  });

  it('falls back to close spellings and says so', async () => {
    const res = await search(`Pyhton for begginers ${tag}`);
    expect(res.fuzzy).toBe(true);
    expect(res.data.map((c) => c.id)).toContain(ids.pythonTitle);
  });

  it('keeps the other filters and an explicit sort', async () => {
    const paid = await search(`python ${tag}`, { minPrice: 100 });
    expect(paid.data.map((c) => c.id)).toEqual([ids.pythonDescription]);
    const cheapFirst = await search(`python ${tag}`, {
      sort: SortOrder.PRICE_DESC,
    });
    expect(cheapFirst.data[0].id).toBe(ids.pythonDescription);
  });

  it('pages through ranked results', async () => {
    const first = await search(`${tag}`, { limit: 2 });
    const second = await search(`${tag}`, { limit: 2, page: 2 });
    expect(first.total).toBe(4);
    const seen = [...first.data, ...second.data].map((c) => c.id);
    expect(new Set(seen).size).toBe(4);
  });

  it('ignores a search made only of punctuation', async () => {
    const res = await search(`"&|!:*`);
    expect(res.fuzzy).toBeUndefined();
  });

  it('keeps the search document current when a title changes', async () => {
    await prisma.course.update({
      where: { id: ids.learn },
      data: { title: `Learn bookkeeping ${tag}` },
    });
    const res = await search(`bookkeeping ${tag}`);
    expect(res.data.map((c) => c.id)).toEqual([ids.learn]);
  });
});
