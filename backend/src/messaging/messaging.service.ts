import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsInboxService } from '../notifications/inbox/notifications-inbox.service';
import { AdminAlertsService } from '../notifications/admin-alerts.service';
import { AGE_STATUS } from '../privacy/privacy.constants';
import {
  CONVERSATIONS_PER_DAY,
  ContextType,
  MESSAGES_PER_HOUR,
  PAGE_SIZE,
} from './messaging.constants';

type Viewer = { id: string; role: string };

/** The two people in a conversation, in the order the table keeps them. */
export function orderedPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

const personSelect = {
  id: true,
  first_name: true,
  last_name: true,
  image: true,
} as const;

/**
 * Private messages between two people about something they share: a course one of them
 * teaches and the other is enrolled in, a booking, or a help request with a bid on it
 * (platform checklist part 26). Either person can block the other or report a message;
 * support decides on reports. Learners under the consent age can message only about a
 * booking or a help request, which a parent or guardian has approved by paying.
 */
@Injectable()
export class MessagingService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly inbox?: NotificationsInboxService,
    @Optional() private readonly adminAlerts?: AdminAlertsService,
  ) {}

  // ── Who may talk to whom ─────────────────────────────────────────────────────

  /** The people a context lets this user message, or a refusal. */
  private async counterparts(
    type: ContextType,
    contextId: string,
    userId: string,
  ): Promise<{
    title: string;
    others: string[];
    aliases?: Map<string, string>;
  }> {
    if (type === 'course') {
      const course = await this.prisma.course.findUnique({
        where: { id: contextId },
        select: { title: true, instructor: { select: { user_id: true } } },
      });
      if (!course) throw new NotFoundException('Course not found');
      const teacher = course.instructor?.user_id;
      if (teacher === userId) {
        // The instructor may message anyone with access; the caller names who
        return { title: course.title, others: ['*enrolled*'] };
      }
      const enrolled = await this.prisma.coursePurchase.findFirst({
        where: {
          user_id: userId,
          course_id: contextId,
          access_revoked_at: null,
        },
        select: { id: true },
      });
      if (!enrolled || !teacher) {
        throw new ForbiddenException(
          'Enrol in the course to message its instructor',
        );
      }
      return { title: course.title, others: [teacher] };
    }
    if (type === 'booking') {
      const b = await this.prisma.booking.findUnique({
        where: { id: contextId },
        select: {
          student_id: true,
          status: true,
          instructor: { select: { user_id: true } },
        },
      });
      const teacher = b?.instructor?.user_id;
      if (!b || !teacher || (b.student_id !== userId && teacher !== userId)) {
        throw new NotFoundException('Booking not found');
      }
      if (b.status === 'awaiting_payment') {
        throw new BadRequestException(
          'You can message about a booking once it is paid',
        );
      }
      return {
        title: '',
        others: [b.student_id === userId ? teacher : b.student_id],
      };
    }
    const r = await this.prisma.helpRequest.findUnique({
      where: { id: contextId },
      select: {
        title: true,
        student_id: true,
        bids: { select: { helper: { select: { id: true, user_id: true } } } },
      },
    });
    if (!r) throw new NotFoundException('Help request not found');
    const helpers = r.bids.map((b) => b.helper.user_id).filter(Boolean);
    if (r.student_id === userId) {
      // The request page shows helpers by their profile id, not their account id
      const aliases = new Map(
        r.bids.map((b) => [b.helper.id, b.helper.user_id]),
      );
      return { title: r.title, others: helpers, aliases };
    }
    if (helpers.includes(userId))
      return { title: r.title, others: [r.student_id] };
    throw new NotFoundException('Help request not found');
  }

  private async assertMayMessage(
    senderId: string,
    recipientId: string,
    type: string,
  ) {
    const [block, people] = await Promise.all([
      this.prisma.userBlock.findFirst({
        where: {
          OR: [
            { blocker_id: senderId, blocked_id: recipientId },
            { blocker_id: recipientId, blocked_id: senderId },
          ],
        },
        select: { blocker_id: true },
      }),
      this.prisma.user.findMany({
        where: { id: { in: [senderId, recipientId] } },
        select: { id: true, age_status: true, status: true, deleted_at: true },
      }),
    ]);
    if (block) {
      throw new ForbiddenException(
        block.blocker_id === senderId
          ? 'You blocked this person. Unblock them to send a message.'
          : "This person isn't taking messages from you",
      );
    }
    const recipient = people.find((p) => p.id === recipientId);
    if (!recipient || recipient.status !== 'active' || recipient.deleted_at) {
      throw new BadRequestException("This person can't get messages");
    }
    const minor = people.some(
      (p) =>
        p.age_status === AGE_STATUS.MINOR_CONSENTED ||
        p.age_status === AGE_STATUS.MINOR_PENDING,
    );
    if (minor && type === 'course') {
      throw new ForbiddenException(
        'Learners under the consent age can message only about a booking or a help request. Course questions can go in the course Q&A.',
      );
    }
  }

  // ── Conversations ────────────────────────────────────────────────────────────

  /** Opens the conversation for this context and person, making it if it is new. */
  async start(
    user: Viewer,
    type: ContextType,
    contextId: string,
    recipientId?: string,
  ) {
    const { others, aliases } = await this.counterparts(
      type,
      contextId,
      user.id,
    );
    if (recipientId && aliases?.has(recipientId))
      recipientId = aliases.get(recipientId);
    let other: string | undefined;
    if (others[0] === '*enrolled*') {
      if (!recipientId) throw new BadRequestException('Choose who to message');
      const enrolled = await this.prisma.coursePurchase.findFirst({
        where: {
          user_id: recipientId,
          course_id: contextId,
          access_revoked_at: null,
        },
        select: { id: true },
      });
      if (!enrolled)
        throw new NotFoundException('That learner is not in this course');
      other = recipientId;
    } else if (recipientId) {
      other = others.find((o) => o === recipientId);
      if (!other)
        throw new NotFoundException('You can’t message that person about this');
    } else if (others.length === 1) {
      other = others[0];
    } else {
      throw new BadRequestException('Choose who to message');
    }
    if (other === user.id)
      throw new BadRequestException("You can't message yourself");
    await this.assertMayMessage(user.id, other, type);

    const [a, b] = orderedPair(user.id, other);
    const key = {
      context_type: type,
      context_id: contextId,
      user_a_id: a,
      user_b_id: b,
    };
    const found = await this.prisma.conversation.findUnique({
      where: { context_type_context_id_user_a_id_user_b_id: key },
      select: { id: true },
    });
    if (found) return { id: found.id, created: false };

    const today = await this.prisma.conversation.count({
      where: {
        started_by: user.id,
        created_at: { gte: new Date(Date.now() - 86_400_000) },
      },
    });
    if (today >= CONVERSATIONS_PER_DAY) {
      throw new HttpException(
        'You have started a lot of conversations today. Try again tomorrow.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    try {
      const made = await this.prisma.conversation.create({
        data: { ...key, started_by: user.id },
        select: { id: true },
      });
      return { id: made.id, created: true };
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        const again = await this.prisma.conversation.findUniqueOrThrow({
          where: { context_type_context_id_user_a_id_user_b_id: key },
          select: { id: true },
        });
        return { id: again.id, created: false };
      }
      throw e;
    }
  }

  private async own(conversationId: string, userId: string) {
    const c = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
    });
    if (!c || (c.user_a_id !== userId && c.user_b_id !== userId)) {
      throw new NotFoundException('Conversation not found');
    }
    const mine = c.user_a_id === userId ? 'a' : 'b';
    return {
      c,
      otherId: mine === 'a' ? c.user_b_id : c.user_a_id,
      lastRead: mine === 'a' ? c.a_last_read_at : c.b_last_read_at,
      otherRead: mine === 'a' ? c.b_last_read_at : c.a_last_read_at,
      readField:
        mine === 'a'
          ? ('a_last_read_at' as const)
          : ('b_last_read_at' as const),
    };
  }

  private async contextTitles(
    rows: { context_type: string; context_id: string }[],
  ) {
    const ids = (t: string) =>
      rows.filter((r) => r.context_type === t).map((r) => r.context_id);
    const [courses, bookings, requests] = await Promise.all([
      this.prisma.course.findMany({
        where: { id: { in: ids('course') } },
        select: { id: true, title: true },
      }),
      this.prisma.booking.findMany({
        where: { id: { in: ids('booking') } },
        select: { id: true, slot: { select: { starts_at: true } } },
      }),
      this.prisma.helpRequest.findMany({
        where: { id: { in: ids('help_request') } },
        select: { id: true, title: true },
      }),
    ]);
    const map = new Map<string, string>();
    courses.forEach((c) => map.set(c.id, c.title));
    // A booking is named by when it is; the app formats the time in the reader's zone
    bookings.forEach((b) =>
      map.set(b.id, b.slot?.starts_at?.toISOString() ?? ''),
    );
    requests.forEach((r) => map.set(r.id, r.title));
    return map;
  }

  /** My conversations, most recent first, with the other person, the last message and unread counts. */
  async list(userId: string, page = 1) {
    const take = PAGE_SIZE;
    const skip = (Math.max(1, Math.floor(page) || 1) - 1) * take;
    const rows = await this.prisma.conversation.findMany({
      where: {
        OR: [{ user_a_id: userId }, { user_b_id: userId }],
        last_message_at: { not: null },
      },
      orderBy: { last_message_at: 'desc' },
      take: take + 1,
      skip,
      include: {
        messages: { orderBy: { created_at: 'desc' }, take: 1 },
      },
    });
    const pageRows = rows.slice(0, take);
    const otherIds = pageRows.map((c) =>
      c.user_a_id === userId ? c.user_b_id : c.user_a_id,
    );
    const [people, titles, blocks] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: otherIds } },
        select: personSelect,
      }),
      this.contextTitles(pageRows),
      this.prisma.userBlock.findMany({
        where: { blocker_id: userId, blocked_id: { in: otherIds } },
        select: { blocked_id: true },
      }),
    ]);
    const byId = new Map(people.map((p) => [p.id, p]));
    const blocked = new Set(blocks.map((b) => b.blocked_id));
    const data = await Promise.all(
      pageRows.map(async (c) => {
        const otherId = c.user_a_id === userId ? c.user_b_id : c.user_a_id;
        const lastRead =
          c.user_a_id === userId ? c.a_last_read_at : c.b_last_read_at;
        const unread = await this.prisma.directMessage.count({
          where: {
            conversation_id: c.id,
            sender_id: { not: userId },
            removed_at: null,
            ...(lastRead ? { created_at: { gt: lastRead } } : {}),
          },
        });
        const last = c.messages[0];
        return {
          id: c.id,
          context_type: c.context_type,
          context_id: c.context_id,
          context_title: titles.get(c.context_id) ?? '',
          other: byId.get(otherId) ?? {
            id: otherId,
            first_name: null,
            last_name: null,
            image: null,
          },
          blocked: blocked.has(otherId),
          last_message: last
            ? {
                body: last.removed_at ? null : last.body.slice(0, 200),
                from_me: last.sender_id === userId,
                created_at: last.created_at,
              }
            : null,
          last_message_at: c.last_message_at,
          unread,
        };
      }),
    );
    return { data, has_more: rows.length > take };
  }

  async unreadCount(userId: string) {
    const rows = await this.prisma.conversation.findMany({
      where: {
        OR: [{ user_a_id: userId }, { user_b_id: userId }],
        last_message_at: { not: null },
      },
      select: {
        id: true,
        user_a_id: true,
        a_last_read_at: true,
        b_last_read_at: true,
        last_message_at: true,
      },
      orderBy: { last_message_at: 'desc' },
      take: 200,
    });
    const waiting = rows.filter((c) => {
      const read = c.user_a_id === userId ? c.a_last_read_at : c.b_last_read_at;
      return !read || (c.last_message_at && c.last_message_at > read);
    });
    if (!waiting.length) return { unread: 0 };
    const unread = await this.prisma.directMessage.count({
      where: {
        conversation_id: { in: waiting.map((c) => c.id) },
        sender_id: { not: userId },
        removed_at: null,
        OR: waiting.map((c) => {
          const read =
            c.user_a_id === userId ? c.a_last_read_at : c.b_last_read_at;
          return read
            ? { conversation_id: c.id, created_at: { gt: read } }
            : { conversation_id: c.id };
        }),
      },
    });
    return { unread };
  }

  /** One conversation: the other person, what it is about, and a page of messages, oldest first. */
  async get(userId: string, conversationId: string, before?: string) {
    const { c, otherId, otherRead } = await this.own(conversationId, userId);
    const beforeDate = before ? new Date(before) : undefined;
    const rows = await this.prisma.directMessage.findMany({
      where: {
        conversation_id: c.id,
        ...(beforeDate && !isNaN(beforeDate.getTime())
          ? { created_at: { lt: beforeDate } }
          : {}),
      },
      orderBy: { created_at: 'desc' },
      take: PAGE_SIZE + 1,
    });
    const [other, titles, iBlocked, theyBlocked] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: otherId },
        select: personSelect,
      }),
      this.contextTitles([c]),
      this.prisma.userBlock.findUnique({
        where: {
          blocker_id_blocked_id: { blocker_id: userId, blocked_id: otherId },
        },
      }),
      this.prisma.userBlock.findUnique({
        where: {
          blocker_id_blocked_id: { blocker_id: otherId, blocked_id: userId },
        },
      }),
    ]);
    const page = rows.slice(0, PAGE_SIZE).reverse();
    return {
      id: c.id,
      context_type: c.context_type,
      context_id: c.context_id,
      context_title: titles.get(c.context_id) ?? '',
      other: other ?? {
        id: otherId,
        first_name: null,
        last_name: null,
        image: null,
      },
      blocked_by_me: !!iBlocked,
      can_send: !iBlocked && !theyBlocked,
      other_read_at: otherRead,
      has_more: rows.length > PAGE_SIZE,
      messages: page.map((m) => ({
        id: m.id,
        from_me: m.sender_id === userId,
        body: m.removed_at ? null : m.body,
        removed: m.removed_at ? (m.removed_by ?? 'sender') : null,
        created_at: m.created_at,
      })),
    };
  }

  async send(userId: string, conversationId: string, text: string) {
    const body = text.trim();
    if (!body) throw new BadRequestException("A message can't be empty");
    const { c, otherId, otherRead, readField } = await this.own(
      conversationId,
      userId,
    );
    await this.assertMayMessage(userId, otherId, c.context_type);
    const recent = await this.prisma.directMessage.count({
      where: {
        sender_id: userId,
        created_at: { gte: new Date(Date.now() - 3_600_000) },
      },
    });
    if (recent >= MESSAGES_PER_HOUR) {
      throw new HttpException(
        'You have sent a lot of messages in the last hour. Try again a little later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const now = new Date();
    const [message] = await this.prisma.$transaction([
      this.prisma.directMessage.create({
        data: { conversation_id: c.id, sender_id: userId, body },
      }),
      // Sending marks the conversation read for the sender
      this.prisma.conversation.update({
        where: { id: c.id },
        data: { last_message_at: now, [readField]: now },
      }),
    ]);
    // One notice until they read it, not one per message
    const caughtUp =
      !c.last_message_at || (otherRead && otherRead >= c.last_message_at);
    if (caughtUp) {
      const sender = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { first_name: true },
      });
      await this.inbox
        ?.notifyEvent(
          otherId,
          'message_received',
          { sender: sender?.first_name ?? '' },
          `/messages/${c.id}`,
        )
        .catch(() => undefined);
    }
    return {
      id: message.id,
      from_me: true,
      body: message.body,
      removed: null,
      created_at: message.created_at,
    };
  }

  async markRead(userId: string, conversationId: string) {
    const { c, readField } = await this.own(conversationId, userId);
    await this.prisma.conversation.update({
      where: { id: c.id },
      data: { [readField]: new Date() },
    });
    return { read: true };
  }

  /** The sender takes back their own message; the other person sees that one was removed. */
  async remove(userId: string, messageId: string) {
    const m = await this.prisma.directMessage.findUnique({
      where: { id: messageId },
    });
    if (!m) throw new NotFoundException('Message not found');
    await this.own(m.conversation_id, userId);
    if (m.sender_id !== userId)
      throw new ForbiddenException('You can remove only your own messages');
    if (m.removed_at) return { removed: true };
    await this.prisma.directMessage.update({
      where: { id: m.id },
      data: { removed_at: new Date(), removed_by: 'sender', body: '' },
    });
    return { removed: true };
  }

  // ── Blocking and reports ─────────────────────────────────────────────────────

  async block(userId: string, otherId: string) {
    if (otherId === userId)
      throw new BadRequestException("You can't block yourself");
    const target = await this.prisma.user.findUnique({
      where: { id: otherId },
      select: { role: true },
    });
    if (!target) throw new NotFoundException('Person not found');
    if (target.role === 'admin')
      throw new BadRequestException("Support staff can't be blocked");
    await this.prisma.userBlock.upsert({
      where: {
        blocker_id_blocked_id: { blocker_id: userId, blocked_id: otherId },
      },
      create: { blocker_id: userId, blocked_id: otherId },
      update: {},
    });
    return { blocked: true };
  }

  async unblock(userId: string, otherId: string) {
    await this.prisma.userBlock.deleteMany({
      where: { blocker_id: userId, blocked_id: otherId },
    });
    return { blocked: false };
  }

  async blocks(userId: string) {
    const rows = await this.prisma.userBlock.findMany({
      where: { blocker_id: userId },
      orderBy: { created_at: 'desc' },
      take: 200,
    });
    const people = await this.prisma.user.findMany({
      where: { id: { in: rows.map((r) => r.blocked_id) } },
      select: personSelect,
    });
    const byId = new Map(people.map((p) => [p.id, p]));
    return rows.map((r) => ({
      person: byId.get(r.blocked_id) ?? { id: r.blocked_id },
      since: r.created_at,
    }));
  }

  async report(
    userId: string,
    messageId: string,
    reason: string,
    details?: string,
  ) {
    const m = await this.prisma.directMessage.findUnique({
      where: { id: messageId },
    });
    if (!m) throw new NotFoundException('Message not found');
    await this.own(m.conversation_id, userId);
    if (m.sender_id === userId)
      throw new BadRequestException("You can't report your own message");
    try {
      await this.prisma.directMessageReport.create({
        data: {
          message_id: m.id,
          reporter_id: userId,
          reason,
          details: details?.trim() || null,
        },
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        throw new ConflictException('You have already reported this message');
      }
      throw e;
    }
    await this.adminAlerts
      ?.alert({
        type: 'admin_message_report',
        title: 'A message was reported',
        body: `A private message was reported (${reason.replace(/_/g, ' ')}).`,
        link: '/admin/message-reports',
        area: 'support',
      })
      .catch(() => undefined);
    return { reported: true };
  }

  // ── Support ──────────────────────────────────────────────────────────────────

  /** Reports waiting for a decision, each with the reported message and the few around it. */
  async pendingReports() {
    const reports = await this.prisma.directMessageReport.findMany({
      where: { status: 'pending' },
      orderBy: { created_at: 'asc' },
      take: 100,
      include: { message: true },
    });
    return Promise.all(
      reports.map(async (r) => {
        const around = await this.prisma.directMessage.findMany({
          where: {
            conversation_id: r.message.conversation_id,
            created_at: {
              gte: new Date(r.message.created_at.getTime() - 3_600_000),
              lte: new Date(r.message.created_at.getTime() + 3_600_000),
            },
          },
          orderBy: { created_at: 'asc' },
          take: 20,
          select: {
            id: true,
            sender_id: true,
            body: true,
            removed_at: true,
            created_at: true,
          },
        });
        return {
          id: r.id,
          reason: r.reason,
          details: r.details,
          reporter_id: r.reporter_id,
          created_at: r.created_at,
          message: {
            id: r.message.id,
            sender_id: r.message.sender_id,
            body: r.message.removed_at ? null : r.message.body,
            created_at: r.message.created_at,
          },
          context: around.map((m) => ({
            ...m,
            body: m.removed_at ? null : m.body,
          })),
        };
      }),
    );
  }

  /** remove: the message is taken down for both people; dismiss: it stays. Either way every report on it is closed. */
  async decideReport(
    adminId: string,
    reportId: string,
    action: 'remove' | 'dismiss',
  ) {
    const r = await this.prisma.directMessageReport.findUnique({
      where: { id: reportId },
    });
    if (!r) throw new NotFoundException('Report not found');
    if (r.status !== 'pending')
      throw new ConflictException('This report has already been decided');
    const now = new Date();
    await this.prisma.$transaction([
      ...(action === 'remove'
        ? [
            this.prisma.directMessage.update({
              where: { id: r.message_id },
              data: { removed_at: now, removed_by: 'admin', body: '' },
            }),
          ]
        : []),
      this.prisma.directMessageReport.updateMany({
        where: { message_id: r.message_id, status: 'pending' },
        data: {
          status: action === 'remove' ? 'removed' : 'dismissed',
          decided_by: adminId,
          decided_at: now,
        },
      }),
    ]);
    return { decided: action };
  }
}
