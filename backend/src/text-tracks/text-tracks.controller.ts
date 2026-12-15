import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { DAuthGuard } from '../common/guards/d-auth.guard';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { Public } from '../identity/identity.decorators';
import { Audited } from '../identity/audited.decorator';
import { TRACK_LIMITS } from './text-track';
import { TextTracksService, type TrackInput } from './text-tracks.service';

@ApiTags('Captions and transcripts')
@Controller('courses/lessons/:lessonId/tracks')
export class TextTracksController {
  constructor(private readonly tracks: TextTracksService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Captions, subtitles, descriptions and transcripts of a lesson',
  })
  list(
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.tracks.list(lessonId, user?.id ?? null);
  }

  @Public()
  @Get(':trackId')
  @ApiOperation({
    summary:
      'One track as JSON: cues with times in seconds, or transcript text',
  })
  get(
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Param('trackId', ParseUUIDPipe) trackId: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.tracks.get(lessonId, trackId, user?.id ?? null);
  }

  @Public()
  @Get(':trackId/vtt')
  @Header('Content-Type', 'text/vtt; charset=utf-8')
  @Header('Cache-Control', 'private, max-age=300')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ summary: 'One captions track as WebVTT, for <track>' })
  vtt(
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Param('trackId', ParseUUIDPipe) trackId: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.tracks.vtt(lessonId, trackId, user?.id ?? null);
  }

  @Post()
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @Audited('lesson.track_saved', {
    targetType: 'lesson',
    targetParam: 'lessonId',
  })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: TRACK_LIMITS.maxBytes, files: 1, fields: 10 },
    }),
  )
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiOperation({
    summary:
      'Add or replace a track (instructor). Captions: a .vtt or .srt file. Transcript: a text file or "text".',
  })
  save(
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @CurrentUser() user: AuthUser,
    @Body() body: TrackInput,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.tracks.save(lessonId, user.id, body ?? {}, file?.buffer);
  }

  @Delete(':trackId')
  @UseGuards(DAuthGuard)
  @ApiBearerAuth()
  @Audited('lesson.track_deleted', {
    targetType: 'lesson',
    targetParam: 'lessonId',
  })
  @ApiOperation({ summary: 'Remove a track (instructor)' })
  remove(
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Param('trackId', ParseUUIDPipe) trackId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tracks.remove(lessonId, trackId, user.id);
  }
}
