/**
 * Badges, skills profiles, supervised mock exams and jobs against a real database (phase F).
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 */
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CredentialSignerService } from '../certificates/credential-signer.service';
import { SkillsService } from '../mastery/skills.service';
import { MasteryService } from '../mastery/mastery.service';
import { ExamsService } from '../exams/exams.service';
import { CredentialsService } from './credentials.service';
import { JobsService } from './jobs.service';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('badges, profiles, supervised exams and jobs (database)', () => {
  let prisma: PrismaService;
  let creds: CredentialsService;
  let jobs: JobsService;
  let exams: ExamsService;
  const tag = randomUUID().slice(0, 8);
  let learner: string;
  let minor: string;
  let schoolAdmin: string;
  let orgId: string;
  let skillA: string;
  let skillB: string;
  let blueprintId: string;

  const user = async (extra: Record<string, unknown> = {}) =>
    (
      await prisma.user.create({
        data: {
          id: randomUUID(),
          email: `cred-${randomUUID().slice(0, 6)}-${tag}@example.test`,
          role: 'student',
          first_name: 'Hana',
          last_name: 'Tesfaye',
          is_email_verified: true,
          ...extra,
        },
      })
    ).id;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const config = new ConfigService({
      FRONTEND_URL: 'https://learn.example.test',
      API_PUBLIC_URL: 'https://api.example.test',
    });
    const signer = new CredentialSignerService(config);
    creds = new CredentialsService(prisma, signer, config);
    jobs = new JobsService(prisma);
    const skills = new SkillsService(prisma);
    exams = new ExamsService(
      prisma,
      skills,
      new MasteryService(prisma, skills),
    );

    learner = await user();
    minor = await user({ age_status: 'minor_consented' });
    schoolAdmin = await user();
    const subject = `cred-${tag}`;
    await skills.import([
      { slug: `c-${tag}`, name: 'Root', subject },
      {
        slug: `c-${tag}.a`,
        name: 'Spreadsheets',
        parent_slug: `c-${tag}`,
        subject,
      },
      {
        slug: `c-${tag}.b`,
        name: 'Bookkeeping',
        parent_slug: `c-${tag}`,
        subject,
      },
    ]);
    skills.clearCache();
    const all = await skills.all();
    skillA = all.find((s) => s.slug === `c-${tag}.a`)!.id;
    skillB = all.find((s) => s.slug === `c-${tag}.b`)!.id;
    for (const id of [learner, minor]) {
      await prisma.skillMastery.create({
        data: {
          user_id: id,
          skill_id: skillA,
          p_known: 0.97,
          attempts: 12,
          correct: 11,
          mastered_at: new Date(),
        },
      });
    }
    const bank = await prisma.questionBank.create({
      data: {
        title: `Bank ${tag}`,
        subject,
        purpose: 'exam',
        status: 'published',
        owner_user_id: schoolAdmin,
      },
    });
    await prisma.bankQuestion.createMany({
      data: Array.from({ length: 10 }, (_, i) => ({
        bank_id: bank.id,
        skill_id: skillB,
        type: 'multiple_choice',
        stem: `Q${i}`,
        options: ['right', 'wrong'],
        correct: '0',
      })),
    });
    await exams.upsert([
      {
        slug: `cred-${tag}`,
        title: 'Bookkeeping mock',
        stream: 'common',
        subject,
        grade: 12,
        duration_min: 20,
        question_count: 10,
        status: 'published',
        pass_percent: 60,
      },
    ]);
    blueprintId = (await prisma.examBlueprint.findUnique({
      where: { slug: `cred-${tag}` },
    }))!.id;
    const org = await prisma.organisation.create({
      data: {
        name: `Bole School ${tag}`,
        seat_limit: 50,
        created_by: schoolAdmin,
      },
    });
    orgId = org.id;
    await prisma.orgMember.createMany({
      data: [
        { org_id: orgId, user_id: schoolAdmin, role: 'owner' },
        { org_id: orgId, user_id: learner, role: 'member' },
      ],
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('issues a signed skill badge once, which anyone can verify and an admin can revoke', async () => {
    const avail = await creds.available(learner);
    expect(avail.skills.map((s) => s.skill_id)).toEqual([skillA]);
    await expect(creds.claim(learner, { skill_id: skillB })).rejects.toThrow(
      'not mastered',
    );
    const b = await creds.claim(learner, { skill_id: skillA });
    expect(b.number).toMatch(/^AXM-/);
    expect((await creds.claim(learner, { skill_id: skillA })).number).toBe(
      b.number,
    );
    expect((await creds.available(learner)).skills).toHaveLength(0);
    const v = await creds.verify(b.number.toLowerCase());
    expect(v).toMatchObject({
      valid: true,
      signature_valid: true,
      title: 'Skill: Spreadsheets',
      recipient_name: 'Hana Tesfaye',
    });
    const c = await creds.credential(b.number);
    expect(
      (
        c.credential as {
          credentialSubject: { achievement: { achievementType: string } };
        }
      ).credentialSubject.achievement.achievementType,
    ).toBe('Competency');
    const ach = await creds.achievement('skill', skillA);
    expect(ach.name).toBe('Spreadsheets');
  });

  it('runs a supervised sitting for members in the window, and badges the pass with the school’s name', async () => {
    const now = new Date();
    const sup = await jobs.createSupervision(schoolAdmin, orgId, {
      blueprint_id: blueprintId,
      opens_at: new Date(now.getTime() - 60_000).toISOString(),
      closes_at: new Date(now.getTime() + 3_600_000).toISOString(),
    });
    await expect(
      jobs.createSupervision(learner, orgId, {
        blueprint_id: blueprintId,
        opens_at: now.toISOString(),
        closes_at: new Date(now.getTime() + 1000).toISOString(),
      }),
    ).rejects.toThrow('owners and admins');
    await expect(
      exams.start(minor, blueprintId, new Date(), sup.code),
    ).rejects.toThrow('members');
    await expect(
      exams.start(
        learner,
        blueprintId,
        new Date(now.getTime() + 2 * 3_600_000),
        sup.code,
      ),
    ).rejects.toThrow('not open');
    const s = await exams.start(
      learner,
      blueprintId,
      new Date(),
      sup.code.toLowerCase(),
    );
    const v = (await exams.view(learner, s.id)) as {
      questions: { id: string }[];
    };
    const answers = Object.fromEntries(
      // Two wrong first, then eight right: the skill ends mastered
      v.questions.map((q, i) => [q.id, i >= 2 ? '0' : '1']),
    );
    const r = await exams.submit(learner, s.id, answers);
    expect(r.percent).toBe(80);
    const avail = await creds.available(learner);
    expect(avail.exams[0]).toMatchObject({
      blueprint_id: blueprintId,
      percent: 80,
      supervised: true,
    });
    const b = await creds.claim(learner, { blueprint_id: blueprintId });
    expect(b.supervised_by).toBe(`Bole School ${tag}`);
    expect(b.score_percent).toBe(80);
    const listed = await jobs.supervisions(schoolAdmin, orgId);
    expect(listed[0].sittings).toBe(1);
  });

  it('keeps profiles private until turned on, and never public for under-18s', async () => {
    await expect(creds.saveProfile(learner, { handle: 'NO' })).rejects.toThrow(
      'lower-case',
    );
    await creds.saveProfile(learner, { handle: `hana-${tag}` });
    await expect(creds.publicProfile(`hana-${tag}`)).rejects.toThrow(
      'not found',
    );
    await creds.saveProfile(learner, {
      is_public: true,
      headline: 'Bookkeeping student',
      show_exam_scores: false,
    });
    const p = await creds.publicProfile(`HANA-${tag}`);
    expect(p.name).toBe('Hana T.');
    expect(p.badges.map((b) => b.kind)).toEqual(['skill']);
    // Spreadsheets, plus Bookkeeping from the 80% exam sitting
    expect(p.mastered_by_subject).toEqual({ [`cred-${tag}`]: 2 });
    await expect(
      creds.saveProfile(minor, { handle: `m-${tag}`, is_public: true }),
    ).rejects.toThrow('under 18');
    await expect(
      creds.saveProfile(minor, { handle: `hana-${tag}` }),
    ).rejects.toThrow('taken');
    expect((await creds.profile(minor)).can_be_public).toBe(false);
  });

  it('posts jobs, matches them to skills, and shares details only on an adult’s consented application', async () => {
    const job = await jobs.createJob(schoolAdmin, orgId, {
      title: 'Junior bookkeeper',
      description: 'Keep the school’s accounts with spreadsheets and ledgers.',
      employment_type: 'part_time',
      skill_ids: [skillA, skillB],
    });
    await expect(
      jobs.createJob(learner, orgId, {
        title: 'x',
        description: 'x'.repeat(30),
        employment_type: 'contract',
      }),
    ).rejects.toThrow('owners and admins');
    const board = await jobs.board(learner);
    const mine = board.find((j) => j.id === job.id)!;
    // Both skills are mastered by now (the exam sitting covered the second)
    expect(mine.match).toBe(100);
    expect(mine.employer).toBe(`Bole School ${tag}`);
    await expect(jobs.apply(minor, job.id, { consent: true })).rejects.toThrow(
      '18',
    );
    await expect(
      jobs.apply(learner, job.id, { consent: false }),
    ).rejects.toThrow('Agree');
    await jobs.apply(learner, job.id, {
      consent: true,
      message: 'I keep my family shop’s books.',
    });
    await expect(
      jobs.apply(learner, job.id, { consent: true }),
    ).rejects.toThrow('already');
    const apps = await jobs.applications(schoolAdmin, job.id);
    expect(apps).toHaveLength(1);
    const shared = apps[0].shared as {
      name: string;
      email: string;
      badges: unknown[];
    };
    expect(shared.name).toBe('Hana Tesfaye');
    expect(shared.badges).toHaveLength(2);
    await jobs.setApplicationStatus(schoolAdmin, apps[0].id, 'shortlisted');
    expect(
      (await jobs.board(learner)).find((j) => j.id === job.id)!.application,
    ).toBe('shortlisted');
    // Withdrawing removes what was shared
    await jobs.withdraw(learner, job.id);
    const row = await prisma.jobApplication.findUnique({
      where: { id: apps[0].id },
    });
    expect(row?.shared).toEqual({});
    expect(await jobs.applications(schoolAdmin, job.id)).toHaveLength(0);
  });

  it('revokes a badge so it no longer verifies', async () => {
    const [b] = await creds.mine(learner);
    await creds.revoke(b.number, 'Issued by mistake');
    const v = await creds.verify(b.number);
    expect(v).toMatchObject({
      valid: false,
      status: 'revoked',
      revocation_reason: 'Issued by mistake',
    });
  });
});
