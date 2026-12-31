import type { Metadata } from 'next';

// The learning player is for enrolled learners: kept out of search results, with none of the
// course page's canonical and language links.
export const metadata: Metadata = { robots: { index: false, follow: false }, alternates: null };

export default function LearnLayout({ children }: { children: React.ReactNode }) {
  return children;
}
