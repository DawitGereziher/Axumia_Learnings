// The course player inside an LMS frame. Same page as /courses/[slug]/learn, served under /lti so
// the LMS origins may frame it; the page itself notices the embedded session and stays inside.
export { default } from '../../../courses/[slug]/learn/page';
