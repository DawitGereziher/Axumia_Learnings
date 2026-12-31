import { Global, Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { TranscodingProcessor } from './transcoding.processor';
import { TranscodingService } from './transcoding.service';
import { HlsController } from './hls.controller';

/**
 * HLS transcoding of uploaded lesson videos (platform checklist part 17). Global, so the lesson
 * editor can queue a video and the player can sign playback links. The queue itself comes from
 * the global QueueModule.
 */
@Global()
@Module({
  imports: [StorageModule],
  controllers: [HlsController],
  providers: [TranscodingProcessor, TranscodingService],
  exports: [TranscodingService],
})
export class TranscodingModule {}
