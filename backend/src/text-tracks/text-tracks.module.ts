import { Module } from '@nestjs/common';
import { TextTracksController } from './text-tracks.controller';
import { TextTracksService } from './text-tracks.service';

@Module({
  controllers: [TextTracksController],
  providers: [TextTracksService],
  exports: [TextTracksService],
})
export class TextTracksModule {}
