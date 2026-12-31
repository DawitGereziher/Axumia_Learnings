import { linkedInAddUrl } from './certificates.service';

describe('LinkedIn certificate link (part 20)', () => {
  it('fills in the certificate and points back to the verify page', () => {
    const url = new URL(
      linkedInAddUrl({
        name: 'Intro to Amharic & Ge’ez',
        organization: 'Axumia Learnings',
        issuedAt: new Date('2026-03-15T22:00:00Z'),
        url: 'https://axumia.example/verify/certificate/AXM-2026-ABC',
        id: 'AXM-2026-ABC',
      }),
    );
    expect(url.origin + url.pathname).toBe(
      'https://www.linkedin.com/profile/add',
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      startTask: 'CERTIFICATION_NAME',
      name: 'Intro to Amharic & Ge’ez',
      organizationName: 'Axumia Learnings',
      issueYear: '2026',
      issueMonth: '3',
      certUrl: 'https://axumia.example/verify/certificate/AXM-2026-ABC',
      certId: 'AXM-2026-ABC',
    });
  });
});
