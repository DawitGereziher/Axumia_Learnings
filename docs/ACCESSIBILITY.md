# Accessibility

Axumia Learnings aims for WCAG 2.2 level AA on the website, and follows the same rules in the phone app. The public statement is at `/accessibility`, from `web/legal/accessibility.<locale>.md`. Keep it current when anything below changes.

## Automated checks (every pull request)

`npm run test:a11y` in `web/`, run by the CI job "Web — accessibility checks":

- axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules on:
  - **public pages**: home, course list, instructors, sign-in, sign-up, password reset, legal texts and the accessibility statement, with Amharic and Arabic versions;
  - **signed-in pages**: messages, a conversation, certificates, course analytics (list and one course) and instructor earnings. The fixture API (`web/e2e/fixture-api.mjs`) answers as a learner or an instructor when the test sets the `e2e_user` cookie.
- The keyboard: the first Tab reaches the skip link, which moves focus to the main content, and a conversation can be read and answered without a mouse.
- `lang` and `dir` follow the language prefix (Arabic is right to left).
- Reduced motion is honoured.
- `node scripts/check-colors.mjs` keeps colours on the theme tokens, whose contrast is checked in both themes.

To add a signed-in page, add it to `SIGNED_IN_PAGES` in `web/e2e/a11y.spec.ts` and give the fixture API the reads the page makes.

## Manual pass (before launch, then once a quarter)

Automated checks find about a third of real problems. A person needs to go through these journeys with a keyboard only, with NVDA on Windows (Chrome or Firefox), and with VoiceOver on an iPhone and TalkBack on an Android phone. For each journey, write down what was hard, then fix it or add it to the "not yet as good as it should be" list in the statement.

| Journey | Steps | Look for |
|---|---|---|
| Find and buy a course | Search, filter, open a course, read the outline, add a coupon, pay with the test gateway | Filters announce how many results; the price and the total are read out; the payment step says where it goes |
| Learn | Open a lesson, play with captions, change speed with the keyboard, take notes, take a quiz, finish the course | Player controls have names; shortcuts don't fight the screen reader; quiz errors and results are announced |
| Book a session | Choose a time in your own time zone, pay, add it to your calendar, move it | Times are read with the day; the calendar file opens; a moved session is announced |
| Get help | Post a help request, compare bids with ratings, accept one, dispute with a reason and a file | Each bid's rating and price are read together; the upload says what it accepts |
| Message | Open a conversation from a course, send, report a message, block | New messages are announced in the log; report and block confirm what they did |
| Teach | Create a course, upload a video and captions, read the course analytics and earnings | Every table has headers; bar values are read as numbers |
| Account | Sign up as a learner under the consent age, ask a guardian, change notification settings, download your data | Each step says what happens next |

Mobile: also check text at 200% (the largest system font size), that every button has a label, and that nothing needs a gesture without another way to do it (long-pressing a message to report it also works through TalkBack's actions menu).

## Known limits

The same list is in the public statement:

- Some older pages announce form errors only on the next focus change.
- Uploaded PDFs and packages depend on the instructor.
- Messages check for new replies every few seconds rather than arriving the moment they are sent.
