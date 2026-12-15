import type { Metadata } from 'next';
import LegalPage from '@/components/LegalPage';

export const metadata: Metadata = { title: 'Cookies and Storage | Axumia Learnings' };

export default function Page() {
  return <LegalPage doc="cookies" />;
}
