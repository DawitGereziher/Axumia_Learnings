# AI tutor and instructor helper (phase B)

## What learners get

A **Tutor** tab in every course's lesson player. Learners ask in Amharic or English; the tutor answers from that course's own lessons (titles, descriptions, transcripts and captions) and names the lessons it used. Conversations are kept per course; learners can rate an answer, report it, or delete a conversation.

## What instructors get

**AI helper** on each course (`/instructor/courses/:id/ai`):

- **Practice questions**: five multiple-choice drafts from a lesson, saved as drafts in one of the course's question banks only when the instructor presses Save.
- **Lesson summary**: bullet points to edit.
- **Amharic captions**: drafted from the English captions with the original timings kept, saved as the lesson's `am` captions only on Save.
- **Check a written answer**: a suggestion (probably right, probably wrong, not sure) with feedback for a written-answer quiz question. The instructor decides.

## Admins

`/admin/ai` (content area) shows use by day and purpose, the limits, ratings, and reported answers to check.

## Providers and the legal gate

| Setting | Meaning |
|---|---|
| `AI_PROVIDER` | `mock` (default), `anthropic` or `openai` (any OpenAI-compatible chat API) |
| `AI_API_KEY`, `AI_MODEL` | the provider's key and model name; never commit the key |
| `AI_BASE_URL` | required for `openai`; optional for `anthropic` |
| `AI_DATA_TRANSFER_APPROVED` | must be `true` before any live provider is used |

Until `AI_DATA_TRANSFER_APPROVED=true`, the platform uses the **mock**, even when a key is set. The mock needs no network: it picks the best-matching sentences from the lesson text, and drafts fill-in-the-blank questions. That keeps everything testable and usable while the legal question (sending learners' questions to a provider outside Ethiopia) is settled. The admin page and the tutor say when they are in practice mode.

## Safety

Before anything goes to a provider:

- **Personal details removed**: phone numbers, email addresses and long digit runs are replaced (`[phone]`, `[email]`, `[number]`) in the question, the history and the stored copy.
- **Crisis words** (English and Amharic) get a caring reply written by us, pointing to trusted people and emergency services. The model is not asked, and nothing is counted against the learner's limit.
- **Unsafe or personal asks** (weapons, drugs, sexual content, passwords, card numbers) are refused with a short reply.
- **Answer keys**: asking for quiz answers, or asking anything while a quiz in that course is open, puts the tutor in hint-only mode.
- **Grounding**: the system prompt limits answers to the course text and asks for citations; when nothing matches, the tutor says so.
- **Learners under 18** (`age_status` minor) are kept out until `AI_MINORS_ENABLED=true`. When it is on, they get a stricter prompt.
- **Reports**: learners can report any answer; admins see and resolve reports.

## Cost limits

| Setting | Default |
|---|---|
| `AI_DAILY_MESSAGES_PER_LEARNER` | 30 questions |
| `AI_DAILY_TOKENS_PER_LEARNER` | 60,000 tokens |
| `AI_DAILY_COPILOT_PER_INSTRUCTOR` | 40 helper uses (grading suggestions count separately) |
| `AI_DAILY_TOKEN_BUDGET` | 2,000,000 tokens across the platform; everything pauses when it is spent |

Days are counted in Addis Ababa time. Limits are checked before a question is saved, so a refused question leaves nothing behind. `AI_TUTOR_ENABLED=false` switches the tutor off.

## Privacy

Conversations, messages and daily use are in the learner's data export and are deleted with the account. The AI provider is listed as a processor in `docs/privacy/DATA_MAP.md`.

## API

- `GET /tutor/status`, `POST /tutor/ask`, `GET /tutor/conversations`, `GET|DELETE /tutor/conversations/:id`, `POST /tutor/messages/:id/feedback`
- `POST /copilot/lessons/:lessonId/questions|summary|captions/translate`, `POST /copilot/grade-suggestion` (instructor of the course, or admin)
- `GET /tutor/admin/usage`, `GET /tutor/admin/reports`, `PATCH /tutor/admin/reports/:id/resolve` (admin, content area)
