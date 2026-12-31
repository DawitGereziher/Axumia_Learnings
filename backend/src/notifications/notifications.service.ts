import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { ConfigService } from '@nestjs/config';
import { frontendUrl } from '../config/frontend-url';
import { PrismaService } from '../prisma/prisma.service';
import { appMetrics } from '../observability/metrics';
import {
  EVENT_CATEGORY,
  layoutStrings,
  localiseParams,
  notificationLocale,
  renderNotification,
  type EventParams,
  type NotificationCategory,
  type NotificationEvent,
  type RenderedMessage,
} from './catalog';
import { NotificationPreferencesService } from './preferences/notification-preferences.service';

export interface EmailOptions {
  to: string;
  subject: string;
  html: string;
}

export interface SmsOptions {
  phone: string;
  message: string;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private transport: nodemailer.Transporter;

  constructor(
    private config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly preferences: NotificationPreferencesService,
  ) {
    this.transport = nodemailer.createTransport({
      host: config.get('SMTP_HOST') || 'smtp.gmail.com',
      port: parseInt(config.get('SMTP_PORT') || '587'),
      secure: config.get('SMTP_SECURE') === 'true',
      auth: {
        user: config.get('SMTP_USER') || '',
        // .env.example has used both names
        pass: config.get('SMTP_PASS') || config.get('SMTP_PASSWORD') || '',
      },
    });
  }

  private webBase(): string {
    return frontendUrl(this.config.get<string>('FRONTEND_URL'));
  }

  /** The API's public address, for the one-click unsubscribe link mail apps call directly. */
  private apiBase(): string {
    return (
      this.config.get<string>('API_PUBLIC_URL') || this.webBase()
    ).replace(/\/+$/, '');
  }

  private from() {
    return `"Axumia Learnings" <${this.config.get('SMTP_FROM') || this.config.get('SMTP_USER') || 'noreply@Axumia.com'}>`;
  }

  /**
   * The email layout: the brand's gold on white (dark-mode mail apps invert it themselves), in
   * the reader's language and direction, with a footer that says why they get it and, for
   * notifications they can turn off, links to stop that kind of email and to choose others.
   */
  renderLayout(
    title: string,
    bodyHtml: string,
    opts: {
      locale?: string | null;
      unsubscribeUrl?: string;
      category?: NotificationCategory;
    } = {},
  ): string {
    const layout = layoutStrings(opts.locale);
    const lang = notificationLocale(opts.locale);
    const manageUrl = `${this.webBase()}/notifications/settings`;
    const unsubscribe =
      opts.unsubscribeUrl && opts.category
        ? ` · <a href="${escapeHtml(opts.unsubscribeUrl)}" style="color:#6b5a1e;">${escapeHtml(layout.unsubscribe(layout.categoryName[opts.category]))}</a>`
        : '';
    return `<!DOCTYPE html>
<html lang="${lang}" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f6f3ea;font-family:'Segoe UI',Helvetica,Arial,'Noto Sans Ethiopic','Nyala',sans-serif;color:#1c1917;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f6f3ea;padding:32px 16px;">
<tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:14px;border:1px solid #e7e0cc;overflow:hidden;">
<tr><td style="background:#111111;padding:22px 28px;">
<span style="color:#d4af37;font-size:22px;font-weight:800;letter-spacing:0.5px;">AXUMIA</span>
<span style="color:#e7d9a8;font-size:13px;letter-spacing:3px;margin-left:8px;">LEARNINGS</span>
</td></tr>
<tr><td style="padding:32px 28px;font-size:15px;line-height:1.65;color:#1c1917;">
${bodyHtml}
</td></tr>
<tr><td style="padding:20px 28px;border-top:1px solid #efe8d4;color:#78716c;font-size:12px;line-height:1.6;">
${escapeHtml(layout.footerWhy)}<br>
<a href="${escapeHtml(manageUrl)}" style="color:#6b5a1e;">${escapeHtml(layout.manage)}</a>${unsubscribe}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  }

  /** Heading, paragraphs and an optional button, all escaped. */
  renderBody(message: RenderedMessage): string {
    const href = message.cta
      ? message.cta.href.startsWith('/')
        ? `${this.webBase()}${message.cta.href}`
        : message.cta.href
      : null;
    return [
      `<h1 style="margin:0 0 16px;font-size:20px;line-height:1.35;color:#111111;">${escapeHtml(message.title)}</h1>`,
      ...message.paragraphs.map(
        (p) => `<p style="margin:0 0 14px;">${escapeHtml(p)}</p>`,
      ),
      href && message.cta
        ? `<p style="margin:26px 0 6px;"><a href="${escapeHtml(href)}" style="background:#d4af37;color:#111111;padding:12px 24px;border-radius:8px;font-weight:700;text-decoration:none;display:inline-block;">${escapeHtml(message.cta.label)}</a></p>`
        : '',
    ].join('\n');
  }

  /** Plain-text version for mail apps that don't show HTML (and for spam filters). */
  renderText(
    message: RenderedMessage,
    opts: { locale?: string | null; unsubscribeUrl?: string } = {},
  ): string {
    const layout = layoutStrings(opts.locale);
    const href = message.cta
      ? message.cta.href.startsWith('/')
        ? `${this.webBase()}${message.cta.href}`
        : message.cta.href
      : null;
    return [
      message.title,
      '',
      ...message.paragraphs,
      ...(href && message.cta ? ['', `${message.cta.label}: ${href}`] : []),
      '',
      '--',
      layout.footerWhy,
      `${layout.manage}: ${this.webBase()}/notifications/settings`,
      ...(opts.unsubscribeUrl ? [opts.unsubscribeUrl] : []),
    ].join('\n');
  }

  /**
   * Sends one notification email in the reader's language, if they haven't turned its
   * category off. The reader is found by email address, as the queued jobs carry it; an address
   * with no account (rare: an invitation) gets English and no preferences.
   */
  async sendEvent<E extends NotificationEvent>(
    to: string,
    event: E,
    params: EventParams[E],
    opts: { sms?: { phone?: string; link?: string } } = {},
  ): Promise<boolean> {
    if (!to) return false;
    const user = await this.prisma.user
      .findUnique({
        where: { email: to },
        select: { id: true, locale: true, time_zone: true },
      })
      .catch(() => null);
    const category = EVENT_CATEGORY[event];
    if (user && !(await this.preferences.allowsEmail(user.id, category))) {
      appMetrics.emailsSkipped.inc({ category });
      return false;
    }
    const locale = user?.locale ?? null;
    const localised = localiseParams(params, locale, user?.time_zone);
    const message = renderNotification(event, localised, locale);
    const unsubscribeUrl =
      user && category !== 'account'
        ? `${this.webBase()}/notifications/unsubscribe?token=${encodeURIComponent(this.preferences.unsubscribeToken(user.id, category))}`
        : undefined;
    const oneClick =
      user && category !== 'account'
        ? `${this.apiBase()}/api/notifications/unsubscribe?token=${encodeURIComponent(this.preferences.unsubscribeToken(user.id, category))}`
        : undefined;
    await this.sendEmail(to, message.subject, this.renderBody(message), {
      locale,
      category,
      unsubscribeUrl,
      text: this.renderText(message, { locale, unsubscribeUrl }),
      headers: oneClick
        ? {
            'List-Unsubscribe': `<${oneClick}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          }
        : undefined,
    });
    if (opts.sms?.phone) {
      await this.sendSms(
        opts.sms.phone,
        `Axumia: ${message.body}${opts.sms.link ? ` ${opts.sms.link}` : ''}`,
      );
    }
    return true;
  }

  /** The digest email: a short list of unread notifications and a button to the inbox. */
  async sendDigest(
    to: string,
    locale: string | null,
    digest: {
      subject: string;
      title: string;
      intro: string;
      open: string;
      items: Array<{ title: string; body: string }>;
    },
  ): Promise<void> {
    const list = digest.items
      .map(
        (i) =>
          `<li style="margin:0 0 12px;"><strong>${escapeHtml(i.title)}</strong><br><span style="color:#57534e;">${escapeHtml(i.body)}</span></li>`,
      )
      .join('');
    const html = [
      `<h1 style="margin:0 0 16px;font-size:20px;color:#111111;">${escapeHtml(digest.title)}</h1>`,
      `<p style="margin:0 0 16px;">${escapeHtml(digest.intro)}</p>`,
      `<ul style="padding-left:18px;margin:0 0 20px;">${list}</ul>`,
      `<p style="margin:24px 0 6px;"><a href="${escapeHtml(`${this.webBase()}/notifications`)}" style="background:#d4af37;color:#111111;padding:12px 24px;border-radius:8px;font-weight:700;text-decoration:none;display:inline-block;">${escapeHtml(digest.open)}</a></p>`,
    ].join('\n');
    const text = [
      digest.title,
      '',
      digest.intro,
      '',
      ...digest.items.map((i) => `- ${i.title}: ${i.body}`),
      '',
      `${digest.open}: ${this.webBase()}/notifications`,
    ].join('\n');
    await this.sendEmail(to, digest.subject, html, { locale, text });
  }

  // ── Send Raw Email ──────────────────────────────────────────────────────────
  async sendEmail(
    to: string,
    subject: string,
    html: string,
    opts: {
      locale?: string | null;
      category?: NotificationCategory;
      unsubscribeUrl?: string;
      text?: string;
      headers?: Record<string, string>;
    } = {},
  ) {
    // Accounts made by an LMS launch have a placeholder address that can never receive mail.
    if (/\.invalid$/i.test(to.trim())) return;
    try {
      const fullHtml = this.renderLayout(subject, html, opts);
      if (!this.config.get('SMTP_USER')) {
        const isProd = this.config.get('NODE_ENV') === 'production';
        if (isProd) {
          this.logger.error(
            `[SMTP Config Error] Cannot send email to ${maskAddress(to)} — SMTP_USER is not configured in production.`,
          );
        } else {
          this.logger.warn(
            `[SMTP Mock] Email to ${maskAddress(to)} | Subject: ${subject}`,
          );
        }
        return;
      }
      await this.transport.sendMail({
        from: this.from(),
        to,
        subject,
        html: fullHtml,
        ...(opts.text ? { text: opts.text } : {}),
        ...(opts.headers ? { headers: opts.headers } : {}),
      });
      this.logger.log(
        `[Email Sent] To: ${maskAddress(to)} | Subject: ${subject}`,
      );
    } catch (err: any) {
      this.logger.error(
        `[Email Failed] To: ${maskAddress(to)} | Error: ${err.message}`,
      );
      // Thrown on, so a queued job is retried with the queue's backoff instead of being lost.
      throw err;
    }
  }

  // ── Send SMS via AfroMessage ────────────────────────────────────────────────
  async sendSms(phone: string, message: string) {
    const token =
      this.config.get<string>('AFROMESSAGE_TOKEN') ||
      this.config.get<string>('AFROMESSAGE_API_KEY');
    const senderId = this.config.get<string>('AFROMESSAGE_SENDER_ID');

    if (!token) {
      const isProd = this.config.get('NODE_ENV') === 'production';
      if (isProd) {
        this.logger.error(
          `[AfroMessage Config Error] Cannot send SMS to ${maskPhone(phone)} — AFROMESSAGE_TOKEN is not configured in production.`,
        );
      } else {
        // The text can hold a sign-in code, so it is logged only on a developer's own machine
        const showText = this.config.get('NODE_ENV') === 'development';
        this.logger.log(
          `[AfroMessage Mock SMS] To: ${maskPhone(phone)}${showText ? ` | Text: "${message}"` : ''}`,
        );
      }
      return;
    }

    try {
      const formattedPhone = phone.startsWith('+')
        ? phone
        : `+251${phone.replace(/^0/, '')}`;
      const response = await fetch('https://api.afromessage.com/api/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          to: formattedPhone,
          message: message,
          sender: senderId || undefined,
        }),
      });

      const data = await response.json();
      if (!response.ok || data.acknowledge !== 'success') {
        throw new Error(
          data.response?.errors?.[0] || data.message || 'AfroMessage API error',
        );
      }

      this.logger.log(
        `[AfroMessage SMS Sent] To: ${maskPhone(formattedPhone)}`,
      );
    } catch (err: any) {
      this.logger.error(
        `[AfroMessage SMS Failed] To: ${maskPhone(phone)} | Error: ${err.message}`,
      );
    }
  }
}

/** An email address as logs show it: the first letter and the domain. */
export function maskAddress(email: string): string {
  const [name, domain] = String(email).split('@');
  return domain ? `${name.charAt(0)}•••@${domain}` : '•••';
}

/** A phone number as logs show it: only the last two digits (checklist part 32). */
export function maskPhone(phone: string): string {
  const digits = String(phone).replace(/\D/g, '');
  return digits.length <= 2 ? '••' : `••••${digits.slice(-2)}`;
}

function escapeHtml(text: string): string {
  return String(text).replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );
}

export { formatSlot } from './catalog';
