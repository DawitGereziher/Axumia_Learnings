import { headers } from 'next/headers';

/**
 * Structured data (schema.org JSON-LD) for search engines. Rendered on the server with the
 * request's CSP nonce; `<` is escaped so text from the API can't close the script element.
 */
export default async function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
  return <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: json }} />;
}
