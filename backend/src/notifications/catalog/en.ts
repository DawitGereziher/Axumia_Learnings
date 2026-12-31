import type { Catalog, LayoutStrings } from './types';

const when = (slot?: string) => (slot ? ` on ${slot}` : '');

export const en: Catalog = {
  welcome: ({ name }) => ({
    title: `Welcome to Axumia${name ? `, ${name}` : ''}`,
    body: 'Your account is ready. Browse courses or book a live session with a verified instructor.',
    subject: 'Welcome to Axumia Learnings',
    paragraphs: [
      'Your account is ready. Here is what you can do right away:',
      'Browse courses in Amharic, Afaan Oromoo, Tigrinya and English, book a live one-to-one session with a verified instructor, and earn certificates employers can check.',
    ],
    cta: { label: 'Browse courses', href: '/courses' },
  }),
  payment_received: ({ amount, currency, item }) => ({
    title: 'Payment received',
    body: `We received your payment of ${amount} ${currency}${item ? ` for ${item}` : ''}.`,
    subject: `Payment received: ${amount} ${currency}`,
    paragraphs: [
      `Thank you. We received your payment of ${amount} ${currency}${item ? ` for ${item}` : ''}.`,
      'Your receipt is in your dashboard.',
    ],
    cta: { label: 'Open my dashboard', href: '/dashboard' },
  }),
  refund_sent: ({ amount, currency }) => ({
    title: 'Your refund was sent',
    body: `A refund of ${amount} ${currency} was sent to the account you paid from.`,
    subject: `Refund sent: ${amount} ${currency}`,
    paragraphs: [
      `A refund of ${amount} ${currency} was sent to the account you paid from.`,
    ],
    cta: { label: 'Open my dashboard', href: '/dashboard' },
  }),
  refund_started: ({ amount, currency }) => ({
    title: 'Your refund is on its way',
    body: `A refund of ${amount} ${currency} was started. It can take a few days to arrive.`,
    subject: `Refund started: ${amount} ${currency}`,
    paragraphs: [
      `A refund of ${amount} ${currency} was started. It can take a few days to arrive in the account you paid from.`,
    ],
    cta: { label: 'Open my dashboard', href: '/dashboard' },
  }),
  booking_requested: ({ student }) => ({
    title: 'New session request',
    body: `${student ? `${student} booked` : 'A student booked'} and paid for a session with you. Confirm it with a meeting link or decline it.`,
    subject: 'New tutoring session request',
    paragraphs: [
      `${student ? `${student} booked` : 'A student booked'} and paid for a live session with you.`,
      'Confirm it with your Google Meet or Zoom link, or decline it so the student is refunded.',
    ],
    cta: { label: 'Review the request', href: '/instructor/bookings' },
  }),
  booking_confirmed: ({ slot }) => ({
    title: 'Your session is confirmed',
    body: `Your tutoring session${when(slot)} is confirmed. The meeting link is on your bookings page.`,
    subject: 'Your tutoring session is confirmed',
    paragraphs: [
      `Your instructor confirmed your live session${when(slot)}.`,
      'The meeting link is on your bookings page. Join a few minutes early.',
    ],
    cta: { label: 'Open my bookings', href: '/my-courses' },
  }),
  booking_rejected: ({ slot, reason, refunded }) => ({
    title: 'Your session request was declined',
    body: `The instructor declined your session request${reason ? `: ${reason}` : '.'}${refunded ? ' Your payment is being refunded.' : ''}`,
    subject: 'Your session request was declined',
    paragraphs: [
      `Your instructor could not take your session${when(slot)}.`,
      ...(reason ? [`Reason given: ${reason}`] : []),
      ...(refunded
        ? ['Your payment is being refunded to the account you paid from.']
        : []),
    ],
    cta: { label: 'Find another time', href: '/instructors' },
  }),
  booking_cancelled: ({ slot, refunded }) => ({
    title: 'Your session booking is cancelled',
    body: `Your session booking${when(slot)} is cancelled.${refunded ? ' Your payment is being refunded.' : ''}`,
    subject: 'Your session booking is cancelled',
    paragraphs: [
      `Your booking for the session${when(slot)} is cancelled.`,
      ...(refunded
        ? ['Your payment is being refunded to the account you paid from.']
        : []),
    ],
  }),
  booking_cancelled_notice: ({ slot }) => ({
    title: 'A student cancelled a session request',
    body: `A student cancelled their request for the session${when(slot)} before you confirmed it. The time is open again.`,
    subject: 'A student cancelled a session request',
    paragraphs: [
      `A student cancelled their request for the session${when(slot)} before you confirmed it. The time is open for booking again.`,
    ],
    cta: { label: 'Open my bookings', href: '/instructor/bookings' },
  }),
  session_reminder: ({ when: w }) => ({
    title:
      w === '1h' ? 'Your session starts in 1 hour' : 'Your session is tomorrow',
    body: `Your live session starts ${w === '1h' ? 'in 1 hour' : 'in 24 hours'}. The meeting link is on your bookings page.`,
    subject:
      w === '1h'
        ? 'Reminder: your session starts in 1 hour'
        : 'Reminder: your session is tomorrow',
    paragraphs: [
      `Your live session starts ${w === '1h' ? 'in 1 hour' : 'in 24 hours'}.`,
      'The meeting link is on your bookings page.',
    ],
    cta: { label: 'Open my bookings', href: '/my-courses' },
  }),
  bid_accepted: ({ request }) => ({
    title: 'Your help bid was accepted',
    body: request
      ? `Your bid on "${request}" was accepted and paid for.`
      : 'Your bid was accepted and paid for.',
    subject: request ? `Bid accepted: ${request}` : 'Your bid was accepted',
    paragraphs: [
      request
        ? `A student accepted your bid on "${request}" and paid for the session.`
        : 'A student accepted your bid and paid for the session.',
      'Add your meeting link to get started.',
    ],
    cta: { label: 'Open my bids', href: '/help-requests/bids' },
  }),
  course_published: ({ title }) => ({
    title: 'Your course is live',
    body: `"${title}" is published and in the catalogue.`,
    subject: `Course published: ${title}`,
    paragraphs: [
      `Congratulations. "${title}" is published and learners can find it in the catalogue.`,
    ],
    cta: { label: 'Open my courses', href: '/instructor/courses' },
  }),
  payout_processed: ({ amount, currency }) => ({
    title: 'Payout sent',
    body: `Your payout of ${amount} ${currency} has been sent.`,
    subject: `Payout sent: ${amount} ${currency}`,
    paragraphs: [
      `Your payout of ${amount} ${currency} has been sent to your payout account.`,
    ],
    cta: { label: 'Open my payouts', href: '/instructor/payouts' },
  }),
  payout_failed: ({ amount, reason }) => ({
    title: 'Your payout could not be sent',
    body: `Your payout of ${amount} ETB could not be sent. The amount is back in your available balance.${reason ? ` Reason: ${reason}` : ''}`,
    subject: 'Your payout could not be sent',
    paragraphs: [
      `Your payout of ${amount} ETB could not be sent. The amount is back in your available balance.`,
      ...(reason ? [`Reason: ${reason}`] : []),
    ],
    cta: { label: 'Open my payouts', href: '/instructor/payouts' },
  }),
  kyc_submitted: () => ({
    title: 'We received your identity check',
    body: 'We received your identity check. An admin usually reviews it within two working days, and we will tell you the result.',
    subject: 'We received your identity check',
    paragraphs: [
      'Thank you. We received your identity check and an admin will review it, usually within two working days.',
      'We will email you when it is approved, or tell you exactly what to fix.',
    ],
    cta: { label: 'See your progress', href: '/settings/instructor?tab=kyc' },
  }),
  kyc_approved: () => ({
    title: 'You are verified and can teach',
    body: 'Your identity check is approved. You can now publish courses and take tutoring sessions.',
    subject: 'You are verified on Axumia',
    paragraphs: [
      'Your identity check is approved, and your instructor profile now shows as verified.',
      'You can publish courses and open times for tutoring sessions.',
    ],
    cta: { label: 'Start teaching', href: '/instructor/courses' },
  }),
  kyc_rejected: ({ reason }) => ({
    title: 'Your identity check needs changes',
    body: `Your identity check was not approved${reason ? `: ${reason}` : '.'} You can fix it and send it again.`,
    subject: 'Your identity check needs changes',
    paragraphs: [
      'Your identity check was not approved yet.',
      ...(reason ? [`What to fix: ${reason}`] : []),
      'You can correct it and send it again from your instructor settings.',
    ],
    cta: { label: 'Fix and send again', href: '/settings/instructor?tab=kyc' },
  }),
  review_received: ({ course, rating }) => ({
    title: 'New review on your course',
    body: `A learner rated "${course}" ${rating} out of 5.`,
    subject: `New ${rating}-star review: ${course}`,
    paragraphs: [
      `A learner left a ${rating} out of 5 review on "${course}".`,
      'You can read it and reply from your course page. A short, kind reply helps other learners decide.',
    ],
    cta: { label: 'Read the review', href: '/instructor/courses' },
  }),
  review_hidden: ({ course, reason }) => ({
    title: 'Your review was hidden',
    body: `Your review of "${course}" was hidden by our moderators${reason ? `: ${reason}` : '.'}`,
    subject: 'Your review was hidden',
    paragraphs: [
      `Your review of "${course}" no longer shows on the course page.`,
      ...(reason ? [`The reason our moderators gave: ${reason}`] : []),
      'If you think this was a mistake, reply to this email and we will look at it again.',
    ],
  }),
  qa_question_asked: ({ course, question }) => ({
    title: 'New question on your course',
    body: `A learner asked in "${course}": ${question}`,
    subject: `New question in ${course}`,
    paragraphs: [
      `A learner asked a question in "${course}":`,
      `"${question}"`,
      'An answer from you is the one learners trust most.',
    ],
    cta: { label: 'Answer the question', href: '/instructor/courses' },
  }),
  qa_question_answered: ({ question, by_instructor }) => ({
    title: by_instructor
      ? 'The instructor answered your question'
      : 'Your question has an answer',
    body: `"${question}" has a new answer.`,
    subject: by_instructor
      ? 'The instructor answered your question'
      : 'Your question has an answer',
    paragraphs: [
      `${by_instructor ? 'The instructor' : 'Someone in the course'} answered your question "${question}".`,
      'If it solved your problem, mark it as the best answer so others find it first.',
    ],
    cta: { label: 'Read the answer', href: '/my-courses' },
  }),
  booking_rescheduled: ({ slot, from_slot, student }) => ({
    title: 'A session moved to a new time',
    body: `${student ?? 'A student'} moved their session${from_slot ? ` from ${from_slot}` : ''}${slot ? ` to ${slot}` : ''}. Please confirm the new time.`,
    subject: 'A session moved to a new time',
    paragraphs: [
      `${student ?? 'A student'} moved their session${from_slot ? ` from ${from_slot}` : ''}${slot ? ` to ${slot}` : ''}.`,
      'The old time is open for booking again. Confirm the new time and add the meeting link, as you did before.',
    ],
    cta: { label: 'Open my bookings', href: '/instructor/bookings' },
  }),
  help_session_disputed: ({ request }) => ({
    title: 'A student disputed a help session',
    body: `The student disputed "${request}". The payment is held until support decides.`,
    subject: 'A help session is disputed',
    paragraphs: [
      `The student said the session for "${request}" wasn't completed as agreed. The payment stays held until our support team decides.`,
      'You can give your side and add evidence, such as screenshots or files you shared, from the help request page.',
    ],
    cta: { label: 'Give your side', href: '/help-requests/bids' },
  }),
  help_dispute_resolved: ({ request, outcome, note }) => ({
    title:
      outcome === 'refund'
        ? 'Dispute decided: refunded to the student'
        : 'Dispute decided: paid to the helper',
    body: `Support decided the dispute about "${request}".${note ? ` ${note}` : ''}`,
    subject: 'The dispute was decided',
    paragraphs: [
      outcome === 'refund'
        ? `Our support team decided the dispute about "${request}" for the student, and the payment is being refunded to them.`
        : `Our support team decided the dispute about "${request}" for the helper, and the payment goes to their earnings.`,
      ...(note ? [`The reason they gave: ${note}`] : []),
    ],
  }),
  message_received: ({ sender }) => ({
    title: sender ? `New message from ${sender}` : 'You have a new message',
    body: 'Open your messages to read it and reply.',
    subject: sender ? `New message from ${sender}` : 'You have a new message',
    paragraphs: [
      'You have a new private message on Axumia Learnings. Open your messages to read it and reply.',
    ],
    cta: { label: 'Open messages', href: '/messages' },
  }),
  org_course_assigned: ({ org, course }) => ({
    title: `${org} gave you a course`,
    body: `You can start "${course}" now.`,
    subject: `${org} gave you a course on Axumia Learnings`,
    paragraphs: [
      `${org} gave you the course "${course}". It's in My Learning, ready when you are.`,
    ],
    cta: { label: 'Start learning', href: '/my-courses' },
  }),
  cohort_class_scheduled: ({ cohort, title, when: at }) => ({
    title: `New live class: ${title}`,
    body: `${cohort} has a live class on ${at}.`,
    subject: `New live class for ${cohort}`,
    paragraphs: [
      `Your cohort ${cohort} has a new live class, "${title}", on ${at}.`,
      'The link to join opens on the cohort page 15 minutes before it starts.',
    ],
    cta: { label: 'Open the cohort', href: '/cohorts' },
  }),
  cohort_review_received: ({ assignment }) => ({
    title: 'A classmate reviewed your work',
    body: `You have a new review on "${assignment}".`,
    subject: 'A classmate reviewed your work',
    paragraphs: [
      `A classmate reviewed your work for "${assignment}". Their scores and comments are on the cohort page.`,
    ],
    cta: { label: 'See the review', href: '/cohorts' },
  }),
  learning_nudge: ({ course }) => ({
    title: 'Pick up where you left off',
    body: `Your place in "${course}" is saved. A few minutes today keeps it going.`,
    subject: 'Pick up where you left off',
    paragraphs: [
      `You started "${course}" and your place is saved. A short lesson or a few practice questions today will help you remember what you learned.`,
    ],
    cta: { label: 'Continue the course', href: '/my-courses' },
  }),
  org_stalled_digest: ({ org, count }) => ({
    title: `${count === 1 ? '1 member has' : `${count} members have`} stopped a course`,
    body: `In ${org}, ${count === 1 ? 'one member has' : `${count} members have`} done nothing in a course for over a week.`,
    subject: `${org}: members who stopped a course`,
    paragraphs: [
      `In ${org}, ${count === 1 ? 'one member has' : `${count} members have`} done nothing for over a week in a course you gave them. The dashboard shows who and where they stopped.`,
    ],
    cta: { label: 'Open the dashboard', href: '/organisations' },
  }),
};

export const enLayout: LayoutStrings = {
  footerWhy:
    'You get this email because you have an account on Axumia Learnings.',
  manage: 'Choose which emails you get',
  unsubscribe: (category) => `Stop emails about ${category}`,
  categoryName: {
    bookings: 'tutoring sessions',
    payments: 'payments and refunds',
    payouts: 'payouts',
    courses: 'your courses',
    help: 'help requests',
    messages: 'messages',
    account: 'your account',
  },
  digestSubject: (count) =>
    `${count} new ${count === 1 ? 'notification' : 'notifications'} on Axumia`,
  digestTitle: 'What you missed',
  digestIntro: (count) =>
    `You have ${count} unread ${count === 1 ? 'notification' : 'notifications'}:`,
  digestOpen: 'Open my notifications',
};
