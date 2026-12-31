/**
 * Reminders, phone and Telegram linking, and practice over SMS and Telegram (phase D), against a
 * real PostgreSQL database. Telegram and SMS sending are replaced by recorders.
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 */
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { SkillsService } from '../mastery/skills.service';
import { MasteryService } from '../mastery/mastery.service';
import { PracticeService } from '../mastery/practice.service';
import { QuestionBanksService } from '../mastery/question-banks.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { ReachService } from './reach.service';
import { TelegramClient } from './telegram.client';
import { TelegramBotService } from './telegram-bot.service';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('reach: reminders, Telegram and SMS (database)', () => {
  let prisma: PrismaService;
  let reach: ReachService;
  let bot: TelegramBotService;
  const tag = randomUUID().slice(0, 8);
  const sms: { to: string; text: string }[] = [];
  const tg: { chat: string; text: string; buttons?: unknown }[] = [];
  let learner: string;
  let skillId: string;
  const chatId = 700000000 + Math.floor(Math.random() * 1_000_000);

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const config = new ConfigService({
      JWT_SECRET: 'test-pepper-0123456789abcdef0123456789',
      SMS_REMINDERS_ENABLED: 'true',
      SMS_DAILY_LIMIT: '1000',
      TELEGRAM_BOT_TOKEN: '123456:AAAbbbCCCdddEEEfffGGGhhhIIIjjjKKKlll',
      TELEGRAM_BOT_USERNAME: 'AxumiaTestBot',
      FRONTEND_URL: 'https://learn.example.test',
    });
    const skills = new SkillsService(prisma);
    const mastery = new MasteryService(prisma, skills);
    const practice = new PracticeService(prisma, skills, mastery);
    const notifications = {
      sendSms: async (to: string, text: string) => {
        sms.push({ to, text });
      },
    } as unknown as NotificationsService;
    const client = new TelegramClient(config);
    jest
      .spyOn(client, 'sendMessage')
      .mockImplementation(async (chat, text, buttons) => {
        tg.push({ chat: String(chat), text, buttons });
        return null;
      });
    jest.spyOn(client, 'answerCallback').mockResolvedValue(null);
    reach = new ReachService(prisma, config, notifications, practice, client);
    bot = new TelegramBotService(reach, client);

    learner = (
      await prisma.user.create({
        data: {
          id: randomUUID(),
          email: `reach-${tag}@example.test`,
          role: 'student',
          first_name: 'Abebe',
          is_email_verified: true,
        },
      })
    ).id;
    const admin = (
      await prisma.user.create({
        data: {
          id: randomUUID(),
          email: `reach-${tag}-a@example.test`,
          role: 'admin',
        },
      })
    ).id;
    const skill = await skills.create({
      slug: `reach-${tag}`,
      name: 'Fractions',
    });
    skillId = skill.id;
    const banks = new QuestionBanksService(prisma);
    const bank = await banks.create(
      { title: `Reach bank ${tag}`, status: 'published' },
      { id: admin, role: 'admin' },
    );
    for (let i = 0; i < 3; i++) {
      await banks.addQuestion(
        bank.id,
        {
          skill_id: skillId,
          type: 'multiple_choice',
          stem: `1/2 + 1/2 = ? (${i})`,
          options: ['0', '1', '2'],
          correct: '1',
          explanation: 'Two halves make one.',
        },
        { id: admin, role: 'admin' },
      );
    }
    // The learner practised the skill ten days ago, so it is due now
    await prisma.skillMastery.create({
      data: {
        user_id: learner,
        skill_id: skillId,
        p_known: 0.8,
        attempts: 3,
        correct: 3,
        last_seen_at: new Date(Date.now() - 10 * 86400_000),
        next_review_at: new Date(Date.now() - 3600_000),
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('confirms a phone with the texted code, and refuses a wrong one', async () => {
    await expect(reach.startPhone(learner, '12345')).rejects.toThrow(
      'Ethiopian mobile',
    );
    // Someone else had this number before: confirming it here takes it off their account
    const other = await prisma.user.create({
      data: {
        id: randomUUID(),
        email: `reach-other-${tag}@example.test`,
        role: 'student',
        first_name: 'Other',
      },
    });
    await prisma.reachSetting.create({
      data: {
        user_id: other.id,
        sms_phone: '+251911000111',
        sms_phone_verified_at: new Date(),
        reminder_channel: 'sms',
      },
    });
    const r = await reach.startPhone(learner, '0911 000 111');
    expect(r.phone).toMatch(/^\+2519/);
    const code = /code is (\d{6})/.exec(sms[sms.length - 1].text)![1];
    await expect(
      reach.verifyPhone(learner, code === '000000' ? '111111' : '000000'),
    ).rejects.toThrow('not right');
    const s = await reach.verifyPhone(learner, code);
    expect(s.sms.phone).toContain('••••');
    const theirs = await prisma.reachSetting.findUnique({
      where: { user_id: other.id },
    });
    expect(theirs?.sms_phone).toBeNull();
    expect(theirs?.reminder_channel).toBe('none');
    await prisma.reachSetting.delete({ where: { user_id: other.id } });
    await prisma.user.delete({ where: { id: other.id } });
    // The code works once
    await expect(reach.verifyPhone(learner, code)).rejects.toThrow(
      'code first',
    );
  });

  it('links a Telegram chat with a one-time code, once', async () => {
    const link = await reach.telegramLink(learner);
    const code = new URL(link.url).searchParams.get('start')!;
    expect(link.url).toContain('t.me/AxumiaTestBot');
    await bot.handle({
      update_id: 1,
      message: {
        chat: { id: chatId, type: 'private' },
        from: { id: chatId, username: 'abebe' },
        text: `/start ${code}`,
      },
    });
    expect(tg[tg.length - 1].text).toContain('Linked to Axumia as Abebe');
    expect((await reach.userForChat(BigInt(chatId)))?.id).toBe(learner);
    await bot.handle({
      update_id: 2,
      message: {
        chat: { id: chatId + 1, type: 'private' },
        text: `/start ${code}`,
      },
    });
    expect(tg[tg.length - 1].text).toContain('expired');
  });

  it('runs a review in Telegram with buttons, and checks each answer on the server', async () => {
    await bot.handle({
      update_id: 3,
      message: {
        chat: { id: chatId, type: 'private' },
        from: { id: chatId },
        text: '/review',
      },
    });
    const q = tg[tg.length - 1];
    expect(q.text).toContain('A) 0');
    const data = (q.buttons as { callback_data: string }[][])[0][1]
      .callback_data;
    expect(data).toMatch(/^a:[0-9a-f-]{36}:1$/);
    await bot.handle({
      update_id: 4,
      callback_query: {
        id: 'cb1',
        from: { id: chatId },
        data,
        message: { chat: { id: chatId, type: 'private' } },
      },
    });
    const fb = tg.find((m) => m.text.startsWith('Correct!'));
    expect(fb?.text).toContain('Two halves make one.');
    // The same button pressed again answers nothing twice
    await bot.handle({
      update_id: 5,
      callback_query: {
        id: 'cb2',
        from: { id: chatId },
        data,
        message: { chat: { id: chatId, type: 'private' } },
      },
    });
    const answers = await prisma.practiceAnswer.count({
      where: { session: { user_id: learner } },
    });
    expect(answers).toBe(1);
  });

  it('sends one reminder a day at the chosen hour, by the chosen channel', async () => {
    const now = new Date('2030-03-04T15:05:00Z'); // 18:05 in Addis Ababa
    await reach.update(learner, { reminder_channel: 'sms', reminder_hour: 18 });
    await prisma.skillMastery.update({
      where: { user_id_skill_id: { user_id: learner, skill_id: skillId } },
      data: { next_review_at: new Date('2030-03-01T00:00:00Z') },
    });
    const before = sms.length;
    const first = await reach.sendReminders(now);
    expect(first.sms).toBeGreaterThanOrEqual(1);
    expect(
      sms.slice(before).some((m) => m.text.includes('due for review')),
    ).toBe(true);
    const second = await reach.sendReminders(new Date(now.getTime() + 600_000));
    expect(second.sms).toBe(0);
  });

  it('answers SMS: GO for a question, a letter for the answer, STOP ends reminders', async () => {
    const phone = (await prisma.reachSetting.findUnique({
      where: { user_id: learner },
    }))!.sms_phone!;
    // Earlier tests answered the only question correctly (practice skips those for a few
    // hours) and moved the review into 2030; start this one from a clean slate
    await prisma.practiceSession.deleteMany({ where: { user_id: learner } });
    await prisma.skillMastery.update({
      where: { user_id_skill_id: { user_id: learner, skill_id: skillId } },
      data: {
        next_review_at: new Date('2020-01-01T00:00:00Z'),
        last_seen_at: new Date('2020-01-01T00:00:00Z'),
      },
    });
    // Strangers get nothing (every SMS costs money)
    expect(await reach.smsReply('0911999888', 'GO')).toBeNull();
    const q = await reach.smsReply(phone, 'go');
    expect(q).toContain('A) 0');
    const fb = await reach.smsReply(phone, 'b');
    expect(fb).toMatch(/^Correct!|^Not quite|^That question/);
    await reach.smsReply(phone, 'STOP');
    expect((await reach.settings(learner)).reminder_channel).toBe('none');
  });

  it('keeps staff out of the mini app', () => {
    expect(() => reach.assertMiniAppUser(null)).toThrow('Link Telegram');
    expect(() =>
      reach.assertMiniAppUser({ role: 'admin', is_email_verified: true }),
    ).toThrow('Staff accounts');
    expect(() =>
      reach.assertMiniAppUser({ role: 'student', is_email_verified: true }),
    ).not.toThrow();
  });
});
