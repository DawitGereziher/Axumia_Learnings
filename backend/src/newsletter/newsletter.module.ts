import { Module } from '@nestjs/common';
import { NewsletterService } from './newsletter.service';
import {
  NewsletterAdminController,
  NewsletterController,
} from './newsletter.controller';

@Module({
  providers: [NewsletterService],
  controllers: [NewsletterController, NewsletterAdminController],
})
export class NewsletterModule {}
