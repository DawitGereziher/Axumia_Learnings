import type { Metadata } from 'next';
import LegalPage from '@/components/LegalPage';

export const metadata: Metadata = { title: 'Terms of Service | Axumia Learnings' };

export default function Page() {
  return <LegalPage doc="terms" />;
}
