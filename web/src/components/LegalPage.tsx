import { getLocale } from 'next-intl/server';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { readLegal, renderLegal, type LegalDoc } from '@/components/LegalDocument';

/** Privacy notice, terms and cookie pages (phase 7), from the files in web/legal/. */
export default async function LegalPage({ doc }: { doc: LegalDoc }) {
  const locale = await getLocale();
  const markdown = readLegal(doc, locale);
  return (
    <>
      <Navbar />
      <main id="main-content" tabIndex={-1} style={{ background: 'var(--bg-primary)', minHeight: '100vh' }}>
        <article className="legal-doc" style={{ maxWidth: 760, margin: '0 auto', padding: '6rem 1.25rem 3rem', color: 'var(--text-primary)', lineHeight: 1.65 }}>
          {renderLegal(markdown)}
        </article>
        <style>{`
          .legal-doc h1 { font-family: Outfit, sans-serif; font-size: 2rem; font-weight: 800; margin: 0 0 1rem; }
          .legal-doc h2 { font-size: 1.25rem; font-weight: 800; margin: 2rem 0 0.6rem; }
          .legal-doc h3 { font-size: 1.05rem; font-weight: 700; margin: 1.5rem 0 0.5rem; }
          .legal-doc p, .legal-doc li { color: var(--text-secondary); font-size: 0.95rem; }
          .legal-doc ul { padding-inline-start: 1.25rem; margin: 0.5rem 0 1rem; }
          .legal-doc table { border-collapse: collapse; width: 100%; margin: 0.75rem 0 1.25rem; font-size: 0.9rem; }
          .legal-doc th, .legal-doc td { border: 1px solid var(--card-border); padding: 0.5rem 0.65rem; text-align: start; vertical-align: top; color: var(--text-secondary); }
          .legal-doc th { color: var(--text-primary); background: var(--bg-secondary); }
          .legal-doc code { font-size: 0.85em; background: var(--bg-secondary); padding: 0 4px; border-radius: 4px; }
        `}</style>
      </main>
      <Footer />
    </>
  );
}
