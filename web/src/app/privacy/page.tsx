import type { Metadata } from 'next';
import LegalPage from '@/components/LegalPage';

export const metadata: Metadata = { title: 'Privacy Notice | Axumia Learnings' };

export default function Page() {
  return <LegalPage doc="privacy" />;
}
