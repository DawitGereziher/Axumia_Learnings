# Personal data breach response

What to do when personal data may have been lost, stolen, changed or seen by someone who should not see it. Ethiopia's Proclamation No. 1321/2024 asks the controller to tell the Ethiopian Communications Authority within 72 hours of becoming aware, and to tell the people affected without undue delay when the breach is likely to harm them. GDPR Article 33 has the same 72-hour rule for EU users.

## Roles

- **Incident lead:** [name, phone]. Runs the response and keeps the log.
- **Technical lead:** [name]. Contains the breach and preserves evidence.
- **Data protection contact:** [name]. Decides on notices and sends them.
- **Owner:** approves the notices.

## The first hour

1. Write down the time you learned of it. The 72 hours start then.
2. Contain it without destroying evidence: revoke leaked keys or tokens, block the access path, take a database snapshot.
3. Open an incident log: what happened, when, who knows, every action and its time.

## Within 24 hours: assess

- Which data? Use `docs/privacy/DATA_MAP.md`. Encrypted fields (KYC, payout accounts, parent emails, two-step secrets) are protected only if `ENCRYPTION_KEY` was not exposed too.
- Whose data, and how many people? Are any of them children?
- What harm could follow: fraud, identity theft, embarrassment, physical risk?
- Use the audit log (`audit_logs`), the content access log and the hosting provider's logs to see what was read.

## Within 72 hours: notify the Authority

Unless the breach is unlikely to harm anyone (record why), send the Ethiopian Communications Authority:

- what happened and when, and when you learned of it;
- the kinds of data and roughly how many people;
- the likely consequences;
- what you have done and will do;
- the data protection contact.

If you do not know everything yet, send what you know and follow up.

## Tell the people affected

When the harm is likely to be serious, email them in plain language: what happened, what data, what we have done, what they can do (change their password, watch for fraud), and who to contact. For a learner under 16, also tell the parent on record.

## Keys and secrets

If `ENCRYPTION_KEY` leaked, the encrypted fields must be treated as exposed. Rotate the key before putting the service back. There is no re-encryption tool yet (see PHASE_7.md, still open), so plan for one before it is needed. If JWT or D-auth secrets leaked, rotate them, which signs everyone out. Secrets in git history are rotated by the owner.

## Afterwards

- Keep the incident log with the records of processing, even for breaches you did not report.
- Hold a short review within two weeks: cause, fix, and what to change so it does not happen again.
