import type { Catalog, LayoutStrings } from './types';

const on = (slot?: string) => (slot ? `በ${slot} ` : '');

/** Amharic, to the glossary in docs/TRANSLATION.md. */
export const am: Catalog = {
  welcome: ({ name }) => ({
    title: `እንኳን ወደ Axumia በደህና መጡ${name ? `፣ ${name}` : ''}`,
    body: 'መለያዎ ዝግጁ ነው። ኮርሶችን ይመልከቱ ወይም ከተረጋገጠ አስተማሪ ጋር የቀጥታ ክፍለ ጊዜ ይያዙ።',
    subject: 'እንኳን ወደ Axumia Learnings በደህና መጡ',
    paragraphs: [
      'መለያዎ ዝግጁ ነው። ወዲያውኑ ማድረግ የሚችሉት፦',
      'በአማርኛ፣ በአፋን ኦሮሞ፣ በትግርኛ እና በእንግሊዝኛ ኮርሶችን ይመልከቱ፣ ከተረጋገጠ አስተማሪ ጋር የቀጥታ የአንድ ለአንድ ክፍለ ጊዜ ይያዙ፣ እና አሰሪዎች ሊያረጋግጡት የሚችሉትን ሰርተፊኬት ያግኙ።',
    ],
    cta: { label: 'ኮርሶችን ይመልከቱ', href: '/courses' },
  }),
  payment_received: ({ amount, currency, item }) => ({
    title: 'ክፍያው ደርሷል',
    body: `${item ? `ለ${item} ` : ''}የከፈሉት ${amount} ${currency} ደርሶናል።`,
    subject: `ክፍያው ደርሷል፦ ${amount} ${currency}`,
    paragraphs: [
      `እናመሰግናለን። ${item ? `ለ${item} ` : ''}የከፈሉት ${amount} ${currency} ደርሶናል።`,
      'ደረሰኝዎ በዳሽቦርድዎ ውስጥ ይገኛል።',
    ],
    cta: { label: 'ዳሽቦርዴን ክፈት', href: '/dashboard' },
  }),
  refund_sent: ({ amount, currency }) => ({
    title: 'ገንዘብዎ ተመልሷል',
    body: `${amount} ${currency} ወደ ከፈሉበት ሂሳብ ተመልሷል።`,
    subject: `ገንዘብ ተመልሷል፦ ${amount} ${currency}`,
    paragraphs: [`${amount} ${currency} ወደ ከፈሉበት ሂሳብ ተመልሷል።`],
    cta: { label: 'ዳሽቦርዴን ክፈት', href: '/dashboard' },
  }),
  refund_started: ({ amount, currency }) => ({
    title: 'ገንዘብዎ በመመለስ ላይ ነው',
    body: `${amount} ${currency} መመለስ ተጀምሯል። ለመድረስ ጥቂት ቀናት ሊወስድ ይችላል።`,
    subject: `ገንዘብ መመለስ ተጀምሯል፦ ${amount} ${currency}`,
    paragraphs: [
      `${amount} ${currency} መመለስ ተጀምሯል። ወደ ከፈሉበት ሂሳብ ለመድረስ ጥቂት ቀናት ሊወስድ ይችላል።`,
    ],
    cta: { label: 'ዳሽቦርዴን ክፈት', href: '/dashboard' },
  }),
  booking_requested: ({ student }) => ({
    title: 'አዲስ የክፍለ ጊዜ ጥያቄ',
    body: `${student ? `${student}` : 'አንድ ተማሪ'} ከእርስዎ ጋር ክፍለ ጊዜ ይዘው ከፍለዋል። በስብሰባ አገናኝ ያረጋግጡት ወይም ውድቅ ያድርጉት።`,
    subject: 'አዲስ የማስጠኛ ክፍለ ጊዜ ጥያቄ',
    paragraphs: [
      `${student ? `${student}` : 'አንድ ተማሪ'} ከእርስዎ ጋር የቀጥታ ክፍለ ጊዜ ይዘው ከፍለዋል።`,
      'በGoogle Meet ወይም Zoom አገናኝዎ ያረጋግጡት፣ ወይም ተማሪው ገንዘባቸው እንዲመለስ ውድቅ ያድርጉት።',
    ],
    cta: { label: 'ጥያቄውን ይመልከቱ', href: '/instructor/bookings' },
  }),
  booking_confirmed: ({ slot }) => ({
    title: 'ክፍለ ጊዜዎ ተረጋግጧል',
    body: `${on(slot)}ያለው የማስጠኛ ክፍለ ጊዜዎ ተረጋግጧል። የስብሰባው አገናኝ በቀጠሮዎች ገጽዎ ላይ ይገኛል።`,
    subject: 'የማስጠኛ ክፍለ ጊዜዎ ተረጋግጧል',
    paragraphs: [
      `አስተማሪዎ ${on(slot)}ያለውን የቀጥታ ክፍለ ጊዜዎን አረጋግጠዋል።`,
      'የስብሰባው አገናኝ በቀጠሮዎች ገጽዎ ላይ ይገኛል። ጥቂት ደቂቃዎች ቀደም ብለው ይግቡ።',
    ],
    cta: { label: 'ቀጠሮዎቼን ክፈት', href: '/my-courses' },
  }),
  booking_rejected: ({ slot, reason, refunded }) => ({
    title: 'የክፍለ ጊዜ ጥያቄዎ ውድቅ ተደርጓል',
    body: `አስተማሪው የክፍለ ጊዜ ጥያቄዎን ውድቅ አድርገዋል${reason ? `፦ ${reason}` : '።'}${refunded ? ' ገንዘብዎ በመመለስ ላይ ነው።' : ''}`,
    subject: 'የክፍለ ጊዜ ጥያቄዎ ውድቅ ተደርጓል',
    paragraphs: [
      `አስተማሪዎ ${on(slot)}ያለውን ክፍለ ጊዜ መውሰድ አልቻሉም።`,
      ...(reason ? [`የተሰጠው ምክንያት፦ ${reason}`] : []),
      ...(refunded ? ['ገንዘብዎ ወደ ከፈሉበት ሂሳብ በመመለስ ላይ ነው።'] : []),
    ],
    cta: { label: 'ሌላ ጊዜ ይፈልጉ', href: '/instructors' },
  }),
  booking_cancelled: ({ slot, refunded }) => ({
    title: 'የክፍለ ጊዜ ቀጠሮዎ ተሰርዟል',
    body: `${on(slot)}ያለው የክፍለ ጊዜ ቀጠሮዎ ተሰርዟል።${refunded ? ' ገንዘብዎ በመመለስ ላይ ነው።' : ''}`,
    subject: 'የክፍለ ጊዜ ቀጠሮዎ ተሰርዟል',
    paragraphs: [
      `${on(slot)}ያለው የክፍለ ጊዜ ቀጠሮዎ ተሰርዟል።`,
      ...(refunded ? ['ገንዘብዎ ወደ ከፈሉበት ሂሳብ በመመለስ ላይ ነው።'] : []),
    ],
  }),
  booking_cancelled_notice: ({ slot }) => ({
    title: 'አንድ ተማሪ የክፍለ ጊዜ ጥያቄ ሰርዘዋል',
    body: `አንድ ተማሪ ${on(slot)}ያለውን የክፍለ ጊዜ ጥያቄ እርስዎ ከማረጋገጥዎ በፊት ሰርዘዋል። ጊዜው እንደገና ክፍት ነው።`,
    subject: 'አንድ ተማሪ የክፍለ ጊዜ ጥያቄ ሰርዘዋል',
    paragraphs: [
      `አንድ ተማሪ ${on(slot)}ያለውን የክፍለ ጊዜ ጥያቄ እርስዎ ከማረጋገጥዎ በፊት ሰርዘዋል። ጊዜው ለቀጠሮ እንደገና ክፍት ነው።`,
    ],
    cta: { label: 'ቀጠሮዎቼን ክፈት', href: '/instructor/bookings' },
  }),
  session_reminder: ({ when }) => ({
    title: when === '1h' ? 'ክፍለ ጊዜዎ በ1 ሰዓት ውስጥ ይጀምራል' : 'ክፍለ ጊዜዎ ነገ ነው',
    body: `የቀጥታ ክፍለ ጊዜዎ ${when === '1h' ? 'በ1 ሰዓት' : 'በ24 ሰዓታት'} ውስጥ ይጀምራል። የስብሰባው አገናኝ በቀጠሮዎች ገጽዎ ላይ ይገኛል።`,
    subject:
      when === '1h'
        ? 'ማስታወሻ፦ ክፍለ ጊዜዎ በ1 ሰዓት ውስጥ ይጀምራል'
        : 'ማስታወሻ፦ ክፍለ ጊዜዎ ነገ ነው',
    paragraphs: [
      `የቀጥታ ክፍለ ጊዜዎ ${when === '1h' ? 'በ1 ሰዓት' : 'በ24 ሰዓታት'} ውስጥ ይጀምራል።`,
      'የስብሰባው አገናኝ በቀጠሮዎች ገጽዎ ላይ ይገኛል።',
    ],
    cta: { label: 'ቀጠሮዎቼን ክፈት', href: '/my-courses' },
  }),
  bid_accepted: ({ request }) => ({
    title: 'የእገዛ ጨረታዎ ተቀባይነት አግኝቷል',
    body: request
      ? `በ"${request}" ላይ ያቀረቡት ጨረታ ተቀባይነት አግኝቶ ተከፍሏል።`
      : 'ጨረታዎ ተቀባይነት አግኝቶ ተከፍሏል።',
    subject: request ? `ጨረታ ተቀባይነት አግኝቷል፦ ${request}` : 'ጨረታዎ ተቀባይነት አግኝቷል',
    paragraphs: [
      request
        ? `አንድ ተማሪ በ"${request}" ላይ ያቀረቡትን ጨረታ ተቀብለው ለክፍለ ጊዜው ከፍለዋል።`
        : 'አንድ ተማሪ ጨረታዎን ተቀብለው ለክፍለ ጊዜው ከፍለዋል።',
      'ለመጀመር የስብሰባ አገናኝዎን ያክሉ።',
    ],
    cta: { label: 'ጨረታዎቼን ክፈት', href: '/help-requests/bids' },
  }),
  course_published: ({ title }) => ({
    title: 'ኮርስዎ ታትሟል',
    body: `"${title}" ታትሞ በካታሎጉ ውስጥ ይገኛል።`,
    subject: `ኮርስ ታትሟል፦ ${title}`,
    paragraphs: [`እንኳን ደስ አለዎት። "${title}" ታትሟል፣ ተማሪዎችም በካታሎጉ ውስጥ ሊያገኙት ይችላሉ።`],
    cta: { label: 'ኮርሶቼን ክፈት', href: '/instructor/courses' },
  }),
  payout_processed: ({ amount, currency }) => ({
    title: 'ክፍያ ተልኳል',
    body: `የ${amount} ${currency} ክፍያዎ ተልኳል።`,
    subject: `ክፍያ ተልኳል፦ ${amount} ${currency}`,
    paragraphs: [`የ${amount} ${currency} ክፍያዎ ወደ የክፍያ ሂሳብዎ ተልኳል።`],
    cta: { label: 'ክፍያዎቼን ክፈት', href: '/instructor/payouts' },
  }),
  payout_failed: ({ amount, reason }) => ({
    title: 'ክፍያዎ ሊላክ አልቻለም',
    body: `የ${amount} ብር ክፍያዎ ሊላክ አልቻለም። መጠኑ ወደ ቀሪ ሂሳብዎ ተመልሷል።${reason ? ` ምክንያት፦ ${reason}` : ''}`,
    subject: 'ክፍያዎ ሊላክ አልቻለም',
    paragraphs: [
      `የ${amount} ብር ክፍያዎ ሊላክ አልቻለም። መጠኑ ወደ ቀሪ ሂሳብዎ ተመልሷል።`,
      ...(reason ? [`ምክንያት፦ ${reason}`] : []),
    ],
    cta: { label: 'ክፍያዎቼን ክፈት', href: '/instructor/payouts' },
  }),
  kyc_submitted: () => ({
    title: 'የማንነት ማረጋገጫዎ ደርሶናል',
    body: 'የማንነት ማረጋገጫዎ ደርሶናል። አስተዳዳሪ ብዙውን ጊዜ በሁለት የሥራ ቀናት ውስጥ ይገመግመዋል፤ ውጤቱንም እናሳውቅዎታለን።',
    subject: 'የማንነት ማረጋገጫዎ ደርሶናል',
    paragraphs: [
      'እናመሰግናለን። የማንነት ማረጋገጫዎ ደርሶናል፤ አስተዳዳሪ ብዙውን ጊዜ በሁለት የሥራ ቀናት ውስጥ ይገመግመዋል።',
      'ሲጸድቅ፣ ወይም ምን ማስተካከል እንዳለብዎ በትክክል በኢሜይል እናሳውቅዎታለን።',
    ],
    cta: { label: 'ሂደትዎን ይመልከቱ', href: '/settings/instructor?tab=kyc' },
  }),
  kyc_approved: () => ({
    title: 'ተረጋግጠዋል፤ ማስተማር ይችላሉ',
    body: 'የማንነት ማረጋገጫዎ ጸድቋል። አሁን ኮርሶችን ማተም እና የማስጠኛ ክፍለ ጊዜዎችን መውሰድ ይችላሉ።',
    subject: 'በAxumia ላይ ተረጋግጠዋል',
    paragraphs: [
      'የማንነት ማረጋገጫዎ ጸድቋል፤ የአስተማሪ መገለጫዎም አሁን የተረጋገጠ ሆኖ ይታያል።',
      'ኮርሶችን ማተም እና ለማስጠኛ ክፍለ ጊዜዎች ጊዜ መክፈት ይችላሉ።',
    ],
    cta: { label: 'ማስተማር ይጀምሩ', href: '/instructor/courses' },
  }),
  kyc_rejected: ({ reason }) => ({
    title: 'የማንነት ማረጋገጫዎ ለውጥ ያስፈልገዋል',
    body: `የማንነት ማረጋገጫዎ አልጸደቀም${reason ? `፦ ${reason}` : '።'} አስተካክለው እንደገና መላክ ይችላሉ።`,
    subject: 'የማንነት ማረጋገጫዎ ለውጥ ያስፈልገዋል',
    paragraphs: [
      'የማንነት ማረጋገጫዎ ገና አልጸደቀም።',
      ...(reason ? [`ማስተካከል ያለብዎ፦ ${reason}`] : []),
      'ከአስተማሪ ቅንብሮችዎ አስተካክለው እንደገና መላክ ይችላሉ።',
    ],
    cta: { label: 'አስተካክለው እንደገና ይላኩ', href: '/settings/instructor?tab=kyc' },
  }),
  review_received: ({ course, rating }) => ({
    title: 'በኮርስዎ ላይ አዲስ ግምገማ',
    body: `አንድ ተማሪ "${course}"ን ከ5 ${rating} ሰጥተዋል።`,
    subject: `አዲስ የ${rating} ኮከብ ግምገማ፦ ${course}`,
    paragraphs: [
      `አንድ ተማሪ በ"${course}" ላይ ከ5 ${rating} የሆነ ግምገማ ትተዋል።`,
      'ከኮርስ ገጽዎ ማንበብና መመለስ ይችላሉ። አጭርና ደግ መልስ ሌሎች ተማሪዎች እንዲወስኑ ይረዳል።',
    ],
    cta: { label: 'ግምገማውን ያንብቡ', href: '/instructor/courses' },
  }),
  review_hidden: ({ course, reason }) => ({
    title: 'ግምገማዎ ተደብቋል',
    body: `ስለ "${course}" የጻፉት ግምገማ በአወያዮቻችን ተደብቋል${reason ? `፦ ${reason}` : '።'}`,
    subject: 'ግምገማዎ ተደብቋል',
    paragraphs: [
      `ስለ "${course}" የጻፉት ግምገማ በኮርሱ ገጽ ላይ ከእንግዲህ አይታይም።`,
      ...(reason ? [`አወያዮቻችን የሰጡት ምክንያት፦ ${reason}`] : []),
      'ስህተት ነው ብለው ካሰቡ ለዚህ ኢሜይል ይመልሱ፣ እንደገና እናየዋለን።',
    ],
  }),
  qa_question_asked: ({ course, question }) => ({
    title: 'በኮርስዎ ላይ አዲስ ጥያቄ',
    body: `አንድ ተማሪ በ"${course}" ጠይቀዋል፦ ${question}`,
    subject: `በ${course} አዲስ ጥያቄ`,
    paragraphs: [
      `አንድ ተማሪ በ"${course}" ጥያቄ ጠይቀዋል፦`,
      `"${question}"`,
      'ተማሪዎች ከሁሉም በላይ የሚያምኑት የእርስዎን መልስ ነው።',
    ],
    cta: { label: 'ጥያቄውን ይመልሱ', href: '/instructor/courses' },
  }),
  qa_question_answered: ({ question, by_instructor }) => ({
    title: by_instructor ? 'አስተማሪው ጥያቄዎን መልሰዋል' : 'ጥያቄዎ መልስ አግኝቷል',
    body: `"${question}" አዲስ መልስ አለው።`,
    subject: by_instructor ? 'አስተማሪው ጥያቄዎን መልሰዋል' : 'ጥያቄዎ መልስ አግኝቷል',
    paragraphs: [
      `${by_instructor ? 'አስተማሪው' : 'በኮርሱ ያለ አንድ ሰው'} "${question}" የሚለውን ጥያቄዎን መልሰዋል።`,
      'ችግርዎን ከፈታ፣ ሌሎች መጀመሪያ እንዲያገኙት እንደ ምርጥ መልስ ምልክት ያድርጉበት።',
    ],
    cta: { label: 'መልሱን ያንብቡ', href: '/my-courses' },
  }),
  booking_rescheduled: ({ slot, from_slot, student }) => ({
    title: 'አንድ ክፍለ ጊዜ ወደ አዲስ ሰዓት ተዛውሯል',
    body: `${student ?? 'አንድ ተማሪ'} ክፍለ ጊዜያቸውን${from_slot ? ` ከ${from_slot}` : ''}${slot ? ` ወደ ${slot}` : ''} አዛውረዋል። እባክዎ አዲሱን ሰዓት ያረጋግጡ።`,
    subject: 'አንድ ክፍለ ጊዜ ወደ አዲስ ሰዓት ተዛውሯል',
    paragraphs: [
      `${student ?? 'አንድ ተማሪ'} ክፍለ ጊዜያቸውን${from_slot ? ` ከ${from_slot}` : ''}${slot ? ` ወደ ${slot}` : ''} አዛውረዋል።`,
      'የድሮው ሰዓት እንደገና ለመመዝገብ ክፍት ነው። እንደበፊቱ አዲሱን ሰዓት ያረጋግጡና የስብሰባ ሊንኩን ያክሉ።',
    ],
    cta: { label: 'ቦታ ማስያዣዎቼን ክፈት', href: '/instructor/bookings' },
  }),
  help_session_disputed: ({ request }) => ({
    title: 'አንድ ተማሪ የእገዛ ክፍለ ጊዜ ተቃውመዋል',
    body: `ተማሪው "${request}"ን ተቃውመዋል። ድጋፍ እስኪወስን ድረስ ክፍያው ተይዟል።`,
    subject: 'የእገዛ ክፍለ ጊዜ ተቃውሞ ቀርቦበታል',
    paragraphs: [
      `ተማሪው ለ"${request}" የነበረው ክፍለ ጊዜ እንደተስማማችሁት አልተጠናቀቀም ብለዋል። የድጋፍ ቡድናችን እስኪወስን ድረስ ክፍያው ተይዞ ይቆያል።`,
      'ከእገዛ ጥያቄው ገጽ የእርስዎን ወገን መግለጽና ማስረጃ (ለምሳሌ ስክሪንሾት ወይም ያጋሯቸው ፋይሎች) ማከል ይችላሉ።',
    ],
    cta: { label: 'የእርስዎን ወገን ይግለጹ', href: '/help-requests/bids' },
  }),
  help_dispute_resolved: ({ request, outcome, note }) => ({
    title:
      outcome === 'refund'
        ? 'ተቃውሞው ተወስኗል፦ ለተማሪው ተመላሽ ሆኗል'
        : 'ተቃውሞው ተወስኗል፦ ለረዳቱ ተከፍሏል',
    body: `ድጋፍ ስለ "${request}" የቀረበውን ተቃውሞ ወስኗል።${note ? ` ${note}` : ''}`,
    subject: 'ተቃውሞው ተወስኗል',
    paragraphs: [
      outcome === 'refund'
        ? `የድጋፍ ቡድናችን ስለ "${request}" የቀረበውን ተቃውሞ ለተማሪው ወስኗል፣ ክፍያውም ለእነሱ ተመላሽ እየሆነ ነው።`
        : `የድጋፍ ቡድናችን ስለ "${request}" የቀረበውን ተቃውሞ ለረዳቱ ወስኗል፣ ክፍያውም ወደ ገቢያቸው ይገባል።`,
      ...(note ? [`የሰጡት ምክንያት፦ ${note}`] : []),
    ],
  }),
  message_received: ({ sender }) => ({
    title: sender ? `ከ${sender} አዲስ መልእክት` : 'አዲስ መልእክት አለዎት',
    body: 'ለማንበብና ለመመለስ መልእክቶችዎን ይክፈቱ።',
    subject: sender ? `ከ${sender} አዲስ መልእክት` : 'አዲስ መልእክት አለዎት',
    paragraphs: [
      'በAxumia Learnings ላይ አዲስ የግል መልእክት አለዎት። ለማንበብና ለመመለስ መልእክቶችዎን ይክፈቱ።',
    ],
    cta: { label: 'መልእክቶችን ክፈት', href: '/messages' },
  }),
  org_course_assigned: ({ org, course }) => ({
    title: `${org} ኮርስ ሰጥቶዎታል`,
    body: `"${course}"ን አሁን መጀመር ይችላሉ።`,
    subject: `${org} በAxumia Learnings ላይ ኮርስ ሰጥቶዎታል`,
    paragraphs: [
      `${org} "${course}" የሚለውን ኮርስ ሰጥቶዎታል። በትምህርቶቼ ውስጥ ዝግጁ ሆኖ ይጠብቅዎታል።`,
    ],
    cta: { label: 'መማር ይጀምሩ', href: '/my-courses' },
  }),
  cohort_class_scheduled: ({ cohort, title, when }) => ({
    title: `አዲስ የቀጥታ ክፍል፦ ${title}`,
    body: `${cohort} በ${when} የቀጥታ ክፍል አለው።`,
    subject: `ለ${cohort} አዲስ የቀጥታ ክፍል`,
    paragraphs: [
      `የእርስዎ ቡድን ${cohort} በ${when} "${title}" የሚል አዲስ የቀጥታ ክፍል አለው።`,
      'የመግቢያው አገናኝ ክፍሉ ከመጀመሩ 15 ደቂቃ በፊት በቡድኑ ገጽ ላይ ይከፈታል።',
    ],
    cta: { label: 'ቡድኑን ክፈት', href: '/cohorts' },
  }),
  cohort_review_received: ({ assignment }) => ({
    title: 'አንድ የክፍል ጓደኛ ሥራዎን ገምግሟል',
    body: `በ"${assignment}" ላይ አዲስ ግምገማ አለዎት።`,
    subject: 'አንድ የክፍል ጓደኛ ሥራዎን ገምግሟል',
    paragraphs: [
      `አንድ የክፍል ጓደኛ ለ"${assignment}" ያቀረቡትን ሥራ ገምግሟል። ነጥቦቹ እና አስተያየቶቹ በቡድኑ ገጽ ላይ ይገኛሉ።`,
    ],
    cta: { label: 'ግምገማውን ይመልከቱ', href: '/cohorts' },
  }),
  learning_nudge: ({ course }) => ({
    title: 'ካቆሙበት ይቀጥሉ',
    body: `በ"${course}" ውስጥ ያሉበት ቦታ ተቀምጧል። ዛሬ ጥቂት ደቂቃዎች ይበቃሉ።`,
    subject: 'ካቆሙበት ይቀጥሉ',
    paragraphs: [
      `"${course}"ን ጀምረዋል፣ ያሉበትም ቦታ ተቀምጧል። ዛሬ አጭር ትምህርት ወይም ጥቂት የልምምድ ጥያቄዎች የተማሩትን እንዲያስታውሱ ይረዳዎታል።`,
    ],
    cta: { label: 'ኮርሱን ቀጥል', href: '/my-courses' },
  }),
  org_stalled_digest: ({ org, count }) => ({
    title: `${count} አባላት ኮርስ አቁመዋል`,
    body: `በ${org} ውስጥ ${count} አባላት ከአንድ ሳምንት በላይ በኮርስ ውስጥ ምንም አልሠሩም።`,
    subject: `${org}፦ ኮርስ ያቆሙ አባላት`,
    paragraphs: [
      `በ${org} ውስጥ ${count} አባላት በሰጧቸው ኮርስ ውስጥ ከአንድ ሳምንት በላይ ምንም አልሠሩም። ዳሽቦርዱ ማን እና የት እንዳቆሙ ያሳያል።`,
    ],
    cta: { label: 'ዳሽቦርዱን ክፈት', href: '/organisations' },
  }),
};

export const amLayout: LayoutStrings = {
  footerWhy: 'ይህን ኢሜይል የሚያገኙት በAxumia Learnings ላይ መለያ ስላለዎት ነው።',
  manage: 'የሚያገኟቸውን ኢሜይሎች ይምረጡ',
  unsubscribe: (category) => `ስለ ${category} የሚላኩ ኢሜይሎችን አቁም`,
  categoryName: {
    bookings: 'የማስጠኛ ክፍለ ጊዜዎች',
    payments: 'ክፍያዎች እና ተመላሾች',
    payouts: 'የአስተማሪ ክፍያዎች',
    courses: 'ኮርሶችዎ',
    help: 'የእገዛ ጥያቄዎች',
    messages: 'መልእክቶች',
    account: 'መለያዎ',
  },
  digestSubject: (count) =>
    `በAxumia ላይ ${count} አዲስ ማሳወቂያ${count === 1 ? '' : 'ዎች'}`,
  digestTitle: 'ያመለጥዎት',
  digestIntro: (count) =>
    `${count} ያልተነበበ ማሳወቂያ${count === 1 ? '' : 'ዎች'} አለዎት፦`,
  digestOpen: 'ማሳወቂያዎቼን ክፈት',
};
