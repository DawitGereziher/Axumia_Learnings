# Badges, skills profiles, supervised exams and jobs (phase F)

## Skill and exam badges

Learners claim badges at `/my-badges`:

- **Skill badges** for skills the mastery model (phase A) puts at 95% or more.
- **Exam badges** for mock exams (phase C) passed at the blueprint's pass mark. A better score, or a supervised pass, updates the same badge with a new credential.

Each badge is an **Open Badges 3.0** credential (`OpenBadgeCredential`, achievement type `Competency` or `Assessment`), signed as a VC-JWT with the same key and issuer as course certificates (`/api/credentials/issuer`, `/api/credentials/jwks.json`). The email is hashed with a salt. Exam badges carry the score and whether the sitting was supervised, and by whom.

Public endpoints: `GET /credentials/badges/:number/verify`, `GET /credentials/badges/:number/credential`, `GET /credentials/achievements/:kind/:id`. The page `/verify/badge/:number` shows the check. Admins can revoke a badge (`POST /credentials/admin/badges/:number/revoke`); deleting an account deletes its badges, so their numbers stop verifying.

## Skills profile

At `/my-badges` a learner picks an address and can make a public profile at `/p/:handle`: first name and last initial, a headline, badges (exam scores can be hidden), certificates, and how many skills they have mastered per subject. It is **off until they turn it on**, and **learners under 18 can't make it public**.

## Supervised ("verified") mock exams

An organisation's owners and admins open a supervised window for a published mock exam at `/organisations/:id/jobs`, which gives a code. Members enter the code when they start the exam; the sitting is then marked as supervised by that organisation, if it is inside the window and they are a member. The organisation is responsible for the supervision itself (in the room, checking who sits). Badges from such sittings say "supervised by …".

There is no remote proctoring (camera, ID check). That would need a provider, a budget and a legal review of recording learners.

## Jobs

Organisations post jobs at `/organisations/:id/jobs` with the skills they ask for. Learners see open jobs at `/jobs`, best match to their mastered skills first.

Applying shares the learner's name, email, badges and certificates, and their message, with **that employer only**, after they tick the consent box. **Learners under 18 can't apply.** Withdrawing removes what was shared. Employers can mark applications seen, shortlisted or declined, and learners see that status.

## Privacy

Badges, the skills profile and job applications are in the learner's data export and are deleted with the account. See `docs/privacy/DATA_MAP.md`.
