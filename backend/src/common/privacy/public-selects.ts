import { Prisma } from '@prisma/client';

/**
 * What anyone may see about a person: a name and a picture. Never the email address.
 * Use this, not `user: true`, wherever a response can reach someone other than that person.
 */
export const PUBLIC_USER_SELECT = {
  id: true,
  first_name: true,
  last_name: true,
  image: true,
} satisfies Prisma.UserSelect;

/**
 * The public face of an instructor: profile, links and stats. Leaves out the identity check
 * (status details, reviewer, rejection reason) and everything in the KYC application.
 */
export const PUBLIC_INSTRUCTOR_SELECT = {
  id: true,
  user_id: true,
  bio: true,
  headline: true,
  hourly_rate: true,
  is_active: true,
  cover_image: true,
  profile_image: true,
  skills: true,
  languages: true,
  experience_years: true,
  location: true,
  website_url: true,
  linkedin_url: true,
  twitter_url: true,
  youtube_url: true,
  total_students: true,
  total_sessions: true,
  avg_rating: true,
  created_at: true,
  updated_at: true,
  user: { select: PUBLIC_USER_SELECT },
} satisfies Prisma.InstructorProfileSelect;
