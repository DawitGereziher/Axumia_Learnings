import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import type { Locale } from '@/i18n/locales';
import { openGraphFor } from '@/lib/seo/metadata';
import { getPublic } from '@/lib/seo/public-api';

type Params = Promise<{ number: string }>;

interface Verification {
  status: 'valid' | 'revoked';
  student_name: string | null;
  course_title: string | null;
  issuer_name: string;
}

/**
 * A link preview for a shared certificate (checklist part 20), so a post on LinkedIn or a
 * message on Telegram shows who completed which course. The page stays out of search results.
 */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number } = await params;
  const [cert, locale] = await Promise.all([
    // Revocation must show quickly, so the answer is kept only a minute
    getPublic<Verification>(`/api/certificates/verify/${encodeURIComponent(number)}`, 60),
    getLocale() as Promise<Locale>,
  ]);
  const t = await getTranslations({ locale, namespace: 'meta' });
  if (!cert) return { title: t('certificateTitleFallback'), robots: { index: false, follow: false } };
  const title = cert.status === 'revoked'
    ? t('certificateRevokedTitle', { number })
    : t('certificateTitle', { name: cert.student_name ?? '', course: cert.course_title ?? '' });
  const description = t('certificateDescription', { issuer: cert.issuer_name, number });
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: openGraphFor(locale, t('siteName'), { title, description, path: `/verify/certificate/${encodeURIComponent(number)}` }),
    twitter: { card: 'summary', title, description },
  };
}

export default function CertificateLayout({ children }: { children: React.ReactNode }) {
  return children;
}
