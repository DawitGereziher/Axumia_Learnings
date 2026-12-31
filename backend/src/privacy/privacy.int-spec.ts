/**
 * Personal data protection against a real PostgreSQL database (migrations applied).
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 *
 * Skipped when the variable is unset. Inserts rows with fresh ids only.
 */
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { CoursesService } from '../courses/courses.service';
import { KycVaultService } from './kyc/kyc-vault.service';
import { KycBackfillService } from './kyc/kyc-backfill.service';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('privacy (database)', () => {
  let prisma: PrismaService;
  let config: ConfigService;
  let vault: KycVaultService;
  let users: UsersService;
  let courses: CoursesService;
  const tag = randomUUID().slice(0, 8);
  const secretEmail = `kyc.instructor.${tag}@example.test`;
  const fayda = `FAN-${tag}-9876`;
  const tin = `TIN${tag}4321`;

  let instructorUserId: string;
  let profileId: string;
  let courseSlug: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    config = new ConfigService({
      NODE_ENV: 'test',
      ENCRYPTION_KEY: 'd'.repeat(64),
      FRONTEND_URL: 'https://app.example.test',
    });
    vault = new KycVaultService(prisma, config);
    users = new UsersService(prisma, vault);
    const cache = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
      delPattern: jest.fn().mockResolvedValue(undefined),
    };
    courses = new CoursesService(
      prisma,
      cache as never,
      { getSignedUrl: jest.fn() } as never,
      {} as never,
      { add: jest.fn().mockResolvedValue(undefined) } as never,
    );

    instructorUserId = randomUUID();
    await prisma.user.create({
      data: {
        id: instructorUserId,
        email: secretEmail,
        first_name: 'Selam',
        last_name: `Teacher${tag}`,
        role: 'instructor',
      },
    });
    await users.submitKycApplication(instructorUserId, {
      legal_name: 'Selam Private Name',
      phone: '+251911000111',
      date_of_birth: '1990-02-03',
      id_type: 'fayda_national_id',
      id_number: `ID-${tag}`,
      fayda_fan_number: fayda,
      tin_number: tin,
      id_front_doc: `kyc/${tag}/front.jpg`,
      selfie_doc: `kyc/${tag}/selfie.jpg`,
      residential_address: 'Bole, house 12',
    } as never);
    const profile = await prisma.instructorProfile.update({
      where: { user_id: instructorUserId },
      data: { kyc_status: 'approved', is_active: true, headline: 'Physics' },
    });
    profileId = profile.id;
    courseSlug = `privacy-course-${tag}`;
    await prisma.course.create({
      data: {
        instructor_id: profileId,
        title: `Privacy course ${tag}`,
        slug: courseSlug,
        description: 'x',
        price: 0,
        status: 'published',
      } as never,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  const secrets = () => [
    secretEmail,
    fayda,
    tin,
    'Selam Private Name',
    '+251911000111',
    `kyc/${tag}/front.jpg`,
    'Bole, house 12',
  ];
  const expectNoSecrets = (value: unknown) => {
    const text = JSON.stringify(value);
    for (const s of secrets()) expect(text).not.toContain(s);
    expect(text).not.toContain('kyc_data');
    expect(text).not.toContain('fayda_fan_number');
    expect(text).not.toContain('tin_number');
  };

  it('stores the application only encrypted, with masked numbers', async () => {
    const row = await prisma.instructorKyc.findUniqueOrThrow({
      where: { profile_id: profileId },
    });
    expect(JSON.stringify(row)).not.toContain(fayda);
    expect(row.fayda_masked).toBe('••••9876');
    expect(row.tin_masked).toBe('••••4321');
    expect(row.doc_count).toBe(2);
    const legacy = await prisma.instructorProfile.findUniqueOrThrow({
      where: { id: profileId },
      select: { kyc_data: true, fayda_fan_number: true, tin_number: true },
    });
    expect(legacy).toEqual({
      kyc_data: null,
      fayda_fan_number: null,
      tin_number: null,
    });
  });

  it('public instructor and course reads contain no private details (D-07)', async () => {
    const directory = await users.listInstructors(1, 100, `Teacher${tag}`);
    expect(directory.data.map((p) => p.id)).toContain(profileId);
    expectNoSecrets(directory);
    expectNoSecrets(await users.getPublicInstructorProfile(profileId));
    expectNoSecrets(await courses.findAll({ search: tag } as never));
    expectNoSecrets(await courses.findOne(courseSlug));
  });

  it('a whole-row read of a profile no longer carries the old KYC columns', async () => {
    const profile = await prisma.instructorProfile.findUniqueOrThrow({
      where: { id: profileId },
    });
    expect(profile).not.toHaveProperty('kyc_data');
    expect(profile).not.toHaveProperty('fayda_fan_number');
  });

  it('the instructor reads their own application back', async () => {
    const own = await users.getOwnKycApplication(instructorUserId);
    expect(own.application?.fayda_fan_number).toBe(fayda);
    expect(own.application?.residential_address).toBe('Bole, house 12');
  });

  it('flags another profile that uses the same Fayda number', async () => {
    const otherUser = randomUUID();
    await prisma.user.create({
      data: { id: otherUser, email: `kyc.dup.${tag}@example.test` },
    });
    await users.submitKycApplication(otherUser, {
      legal_name: 'Someone Else',
      phone: '+251900000000',
      date_of_birth: '1991-01-01',
      id_type: 'fayda_national_id',
      id_number: 'x',
      fayda_fan_number: fayda.toLowerCase().replace(/-/g, ' '),
      id_front_doc: 'a',
      selfie_doc: 'b',
    } as never);
    const otherProfile = await prisma.instructorProfile.findUniqueOrThrow({
      where: { user_id: otherUser },
    });
    const summary = await vault.summaries([profileId]);
    expect(summary.get(profileId)?.shared_with_profiles).toEqual([
      otherProfile.id,
    ]);
  });

  it('backfill moves plain-text applications into the encrypted store', async () => {
    const oldUser = randomUUID();
    await prisma.user.create({
      data: { id: oldUser, email: `kyc.legacy.${tag}@example.test` },
    });
    const old = await prisma.instructorProfile.create({
      data: {
        user_id: oldUser,
        kyc_status: 'submitted',
        kyc_data: { legal_name: 'Legacy Person', phone: '+251922' },
        fayda_fan_number: `OLD${tag}1111`,
        tin_number: null,
        kyc_docs: ['kyc/old/front.jpg'],
      },
      select: { id: true },
    });
    const backfill = new KycBackfillService(prisma, vault);
    const dry = await backfill.run({ apply: false });
    expect(dry.profiles_with_plain_text).toBeGreaterThanOrEqual(1);
    await backfill.run({ apply: true });
    const app = await vault.read(old.id);
    expect(app).toMatchObject({
      legal_name: 'Legacy Person',
      fayda_fan_number: `OLD${tag}1111`,
      other_docs: ['kyc/old/front.jpg'],
    });
    const cleared = await prisma.instructorProfile.findUniqueOrThrow({
      where: { id: old.id },
      select: { kyc_data: true, fayda_fan_number: true, kyc_docs: true },
    });
    expect(cleared).toEqual({
      kyc_data: null,
      fayda_fan_number: null,
      kyc_docs: [],
    });
    expect(
      (await backfill.run({ apply: false })).profiles_with_plain_text,
    ).toBe(0);
  });
});
