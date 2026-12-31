import type { Metadata } from 'next';
import LegalPage from '@/components/LegalPage';

export const metadata: Metadata = { title: 'Accessibility statement | Axumia Learnings' };

export default function Page() {
  return <LegalPage doc="accessibility" />;
}
