/**
 * Grade 12 mock exams against a real database (phase C).
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 */
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { SkillsService } from '../mastery/skills.service';
import { MasteryService } from '../mastery/mastery.service';
import { ExamsService } from './exams.service';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('mock exams (database)', () => {
  let prisma: PrismaService;
  let exams: ExamsService;
  const tag = randomUUID().slice(0, 8);
  const subject = `exam-maths-${tag}`;
  let learner: string;
  let teacher: string;
  let outsider: string;
  let orgId: string;
  let blueprintId: string;
  let calc: string;
  let stats: string;

  const user = async (role = 'student') =>
    (
      await prisma.user.create({
        data: {
          id: randomUUID(),
          email: `exam-${randomUUID().slice(0, 6)}-${tag}@example.test`,
          role,
          first_name: 'Hana',
          last_name: 'Test',
          is_email_verified: true,
        },
      })
    ).id;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const skills = new SkillsService(prisma);
    exams = new ExamsService(
      prisma,
      skills,
      new MasteryService(prisma, skills),
    );
    learner = await user();
    teacher = await user();
    outsider = await user();
    const admin = await user('admin');

    await skills.import([
      { slug: `x-${tag}`, name: 'Maths 12', subject, grade: 12 },
      {
        slug: `x-${tag}.calc`,
        name: 'Calculus',
        parent_slug: `x-${tag}`,
        subject,
        grade: 12,
      },
      {
        slug: `x-${tag}.calc.d`,
        name: 'Derivatives',
        parent_slug: `x-${tag}.calc`,
        subject,
        grade: 12,
      },
      {
        slug: `x-${tag}.stats`,
        name: 'Statistics',
        parent_slug: `x-${tag}`,
        subject,
        grade: 12,
      },
    ]);
    skills.clearCache();
    const all = await skills.all();
    const id = (slug: string) => all.find((s) => s.slug === slug)!.id;
    calc = id(`x-${tag}.calc`);
    stats = id(`x-${tag}.stats`);
    const deriv = id(`x-${tag}.calc.d`);

    const bank = await prisma.questionBank.create({
      data: {
        title: `Grade 12 maths ${tag}`,
        subject,
        grade: 12,
        purpose: 'exam',
        status: 'published',
        owner_user_id: admin,
      },
    });
    // 8 derivative questions (answer 1), 6 statistics questions (answer 0)
    await prisma.bankQuestion.createMany({
      data: [
        ...Array.from({ length: 8 }, (_, i) => ({
          bank_id: bank.id,
          skill_id: deriv,
          type: 'multiple_choice',
          stem: `d/dx of x^${i + 2}?`,
          options: ['x', `${i + 2}x^${i + 1}`, '0', '1'],
          correct: '1',
          explanation: 'Power rule.',
        })),
        ...Array.from({ length: 6 }, (_, i) => ({
          bank_id: bank.id,
          skill_id: stats,
          type: 'multiple_choice',
          stem: `Mean of ${i} and ${i + 2}?`,
          options: [`${i + 1}`, `${i}`, `${i + 2}`, '0'],
          correct: '0',
        })),
      ],
    });

    const res = await exams.upsert([
      {
        slug: `maths-${tag}`,
        title: 'Maths mock',
        stream: 'natural',
        subject,
        duration_min: 60,
        question_count: 12,
        sections: [
          { skill_slug: `x-${tag}.calc`, count: 6 },
          { skill_slug: `x-${tag}.stats`, count: 4 },
        ],
        status: 'published',
        pass_percent: 50,
      },
    ]);
    expect(res.created).toBe(1);
    blueprintId = (await prisma.examBlueprint.findUnique({
      where: { slug: `maths-${tag}` },
    }))!.id;

    const org = await prisma.organisation.create({
      data: { name: `School ${tag}`, seat_limit: 50, created_by: teacher },
    });
    orgId = org.id;
    await prisma.orgMember.createMany({
      data: [
        { org_id: orgId, user_id: teacher, role: 'admin' },
        { org_id: orgId, user_id: learner, role: 'member' },
      ],
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('refuses blueprints with unknown skills or too many section questions', async () => {
    await expect(
      exams.upsert([
        {
          slug: `bad-${tag}`,
          title: 'Bad',
          stream: 'natural',
          subject,
          duration_min: 30,
          question_count: 10,
          sections: [{ skill_slug: 'nope', count: 2 }],
        },
      ]),
    ).rejects.toThrow('Unknown skill');
    await expect(
      exams.upsert([
        {
          slug: `bad-${tag}`,
          title: 'Bad',
          stream: 'natural',
          subject,
          duration_min: 30,
          question_count: 5,
          sections: [{ skill_slug: `x-${tag}.calc`, count: 6 }],
        },
      ]),
    ).rejects.toThrow('more questions');
  });

  it('shows a prediction and plan before any sitting', async () => {
    const d = await exams.detail(learner, `maths-${tag}`);
    expect(d.available_questions).toBe(14);
    expect(d.prediction.confidence).toBe('low');
    expect(d.weak_skills.map((w) => w.skill_id)).toEqual([calc, stats]);
    expect(d.plan).toHaveLength(7);
  });

  it('runs a timed sitting: questions without answers, saved answers, graded once, mastery updated', async () => {
    const s = await exams.start(learner, blueprintId);
    expect(s.resumed).toBe(false);
    expect((await exams.start(learner, blueprintId)).id).toBe(s.id);
    const v = (await exams.view(learner, s.id)) as unknown as {
      questions: { id: string; stem: string; correct?: string }[];
      seconds_left: number;
    };
    expect(v.questions).toHaveLength(12);
    expect(v.questions[0].correct).toBeUndefined();
    expect(v.seconds_left).toBeGreaterThan(3500);
    await expect(exams.view(outsider, s.id)).rejects.toThrow('not found');

    // Right on every derivative question, wrong on every statistics one
    const answers: Record<string, string> = {};
    for (const q of v.questions)
      answers[q.id] = q.stem.startsWith('d/dx') ? '1' : '3';
    const ids = Object.keys(answers);
    await exams.save(
      learner,
      s.id,
      Object.fromEntries(ids.slice(0, 5).map((k) => [k, answers[k]])),
    );
    await expect(
      exams.save(learner, s.id, { [randomUUID()]: '1' }),
    ).rejects.toThrow('not in this exam');
    const r = await exams.submit(
      learner,
      s.id,
      Object.fromEntries(ids.slice(5).map((k) => [k, answers[k]])),
    );
    const derivCount = v.questions.filter((q) =>
      q.stem.startsWith('d/dx'),
    ).length;
    expect(r.correct).toBe(derivCount);
    expect(r.total).toBe(12);
    expect(r.by_skill.find((b) => b.skill_id === calc)).toMatchObject({
      correct: derivCount,
      total: derivCount,
    });
    expect(r.questions.every((q) => q.correct !== undefined)).toBe(true);
    // Submitting again changes nothing and records nothing twice
    await exams.submit(learner, s.id);
    const events = await prisma.learningEvent.count({
      where: { user_id: learner, source: 'exam' },
    });
    expect(events).toBe(12);
    const m = await prisma.skillMastery.findMany({
      where: { user_id: learner },
    });
    expect(m.length).toBe(2);
    // The prediction now uses the mock and the new mastery
    expect(r.prediction.mocks_used).toBe(1);
    expect(r.weak_skills[0].skill_id).toBe(stats);
    await expect(exams.save(learner, s.id, {})).rejects.toThrow('finished');
  });

  it('closes a sitting whose time ran out and grades what was saved', async () => {
    const s = await exams.start(learner, blueprintId);
    const later = new Date(Date.now() + 2 * 3_600_000);
    const v = await exams.view(learner, s.id, later);
    expect(v).toMatchObject({ status: 'expired', finished: true });
    const r = await exams.result(learner, s.id);
    expect(r.correct).toBe(0);
    expect(r.status).toBe('expired');
  });

  it('shows member results to the organisation’s admins only', async () => {
    await expect(exams.orgResults(learner, orgId)).rejects.toThrow('admins');
    await expect(exams.orgResults(outsider, orgId)).rejects.toThrow('admins');
    const res = await exams.orgResults(teacher, orgId);
    const me = res.learners.find((l) => l.user_id === learner)!;
    expect(me.mocks).toBe(2);
    expect(me.best[`maths-${tag}`]).toBeGreaterThan(0);
    expect(res.blueprints[0].slug).toBe(`maths-${tag}`);
  });

  it('lists exams with best and last results', async () => {
    const list = await exams.list(learner);
    const mine = list.find((b) => b.slug === `maths-${tag}`)!;
    expect(mine.attempts).toBe(2);
    expect(mine.last_percent).toBe(0);
    expect(mine.open_attempt).toBeNull();
  });
});
