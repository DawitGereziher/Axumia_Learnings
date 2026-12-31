import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ObservabilityModule } from './observability/observability.module';
import { PrismaModule } from './prisma/prisma.module';
import { UsersModule } from './users/users.module';
import { CoursesModule } from './courses/courses.module';
import { BookingsModule } from './bookings/bookings.module';
import { PaymentsModule } from './payments/payments.module';
import { FinanceModule } from './finance/finance.module';
import { CourseReviewsModule } from './reviews/reviews.module';
import { NotificationsModule } from './notifications/notifications.module';
import { TranscodingModule } from './transcoding/transcoding.module';
import { NewsletterModule } from './newsletter/newsletter.module';
import { StorageModule } from './storage/storage.module';
import { QueueModule } from './queue/queue.module';
import { AdminModule } from './admin/admin.module';
import { HealthModule } from './health/health.module';
import { ResourcesModule } from './resources/resources.module';
import { SessionMonitoringModule } from './session-monitoring/session-monitoring.module';
import { HelpRequestsModule } from './help-requests/help-requests.module';
import { MessagingModule } from './messaging/messaging.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { OrganisationsModule } from './organisations/organisations.module';
import { ContentModule } from './content/content.module';
import { CommonModule } from './common/common.module';
import { IdentityModule } from './identity/identity.module';
import { CertificatesModule } from './certificates/certificates.module';
import { QuizModule } from './quiz/quiz.module';
import { GamificationModule } from './gamification/gamification.module';
import { MasteryModule } from './mastery/mastery.module';
import { ReachModule } from './reach/reach.module';
import { ExamsModule } from './exams/exams.module';
import { CohortsModule } from './cohorts/cohorts.module';
import { CredentialsModule } from './credentials/credentials.module';
import { EnterpriseModule } from './enterprise/enterprise.module';
import { InsightsModule } from './insights/insights.module';
import { TutorModule } from './tutor/tutor.module';
import { LeaderboardModule } from './leaderboard/leaderboard.module';
import { LtiModule } from './lti/lti.module';
import { PackagesModule } from './packages/packages.module';
import { TextTracksModule } from './text-tracks/text-tracks.module';
import { IntegrationsModule } from './integrations/integrations.module';
import { PrivacyModule } from './privacy/privacy.module';
import { validateEnv } from './config/env.validation';
import { ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { CustomThrottlerGuard } from './common/guards/custom-throttler.guard';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ThrottlerModule.forRoot([
      {
        name: 'short',
        ttl: 1000,
        limit: 10,
      },
      {
        name: 'medium',
        ttl: 10000,
        limit: 30,
      },
      {
        name: 'long',
        ttl: 60000,
        limit: 100,
      },
    ]),
    // Infrastructure
    QueueModule, // Global BullMQ — must be before modules that use queues
    PrismaModule,
    CommonModule,
    ObservabilityModule, // queue metrics and failed-job reporting (docs/operations/OBSERVABILITY.md)
    IdentityModule, // global deny-by-default AuthGuard, sessions, audit log
    // Feature modules
    UsersModule,
    CoursesModule,
    BookingsModule,
    FinanceModule,
    PaymentsModule,
    CourseReviewsModule,
    NotificationsModule,
    TranscodingModule,
    NewsletterModule,
    StorageModule,
    ContentModule,
    CertificatesModule,
    // Platform modules
    AdminModule,
    ResourcesModule,
    HelpRequestsModule,
    MessagingModule,
    AnalyticsModule,
    OrganisationsModule,
    SessionMonitoringModule,
    HealthModule,
    QuizModule,
    GamificationModule,
    LeaderboardModule,
    MasteryModule,
    ReachModule,
    ExamsModule,
    CohortsModule,
    CredentialsModule,
    EnterpriseModule,
    InsightsModule,
    TutorModule,
    // Interoperability (phase 5)
    LtiModule,
    PackagesModule,
    TextTracksModule,
    IntegrationsModule,
    // Personal data protection (phase 7)
    PrivacyModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: CustomThrottlerGuard,
    },
  ],
})
export class AppModule {}
