import { Module } from '@nestjs/common';
import { CoursesModule } from '../courses/courses.module';
import { LearningModule } from '../learning/learning.module';
import { IntegrationsModule } from '../integrations/integrations.module';
import { StorageModule } from '../storage/storage.module';
import { PackagesService } from './packages.service';
import { PackageStoreService } from './package-store.service';
import { Cmi5LrsService } from './cmi5-lrs.service';
import {
  ContentHostController,
  PackagesController,
} from './packages.controller';

@Module({
  imports: [CoursesModule, LearningModule, IntegrationsModule, StorageModule],
  providers: [PackagesService, PackageStoreService, Cmi5LrsService],
  controllers: [PackagesController, ContentHostController],
  exports: [PackagesService],
})
export class PackagesModule {}
