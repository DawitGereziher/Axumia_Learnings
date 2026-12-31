import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { Roles } from '../common/decorators/roles.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { Public } from '../identity/identity.decorators';
import { Audited } from '../identity/audited.decorator';
import { FlagsService } from './flags.service';
import { MetricsService } from './metrics.service';
import { RecommendationsService } from './recommendations.service';
import { AUDIENCES, METRICS } from './flags';

class FlagDto {
  @IsString() @Length(3, 300) description!: string;
  @IsBoolean() enabled!: boolean;
  @Type(() => Number) @IsInt() @Min(0) @Max(100) rollout_pct!: number;
  @IsIn(AUDIENCES as unknown as string[]) audience!: string;
  @IsOptional() @IsArray() variants?: unknown[] | null;
  @IsOptional() @IsIn(METRICS as unknown as string[]) primary_metric?:
    string | null;
}

class RecomputeDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(90) days!: number;
}

@ApiTags('insights')
@Controller()
export class InsightsController {
  constructor(
    private readonly flags: FlagsService,
    private readonly metrics: MetricsService,
    private readonly recs: RecommendationsService,
  ) {}

  @Public()
  @Get('flags/public')
  @ApiOperation({ summary: 'Features switched on for everyone' })
  publicFlags() {
    return this.flags.publicFlags();
  }

  @Get('flags')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Features and experiment versions for me (records seeing an experiment)',
  })
  mine(@CurrentUser() user: AuthUser) {
    return this.flags.forUser(user.id);
  }

  @Get('recommendations/me')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Reviews due, hardest skills and suggested courses',
  })
  recommendations(@CurrentUser() user: AuthUser) {
    return this.recs.forUser(user.id);
  }

  @Get('insights/admin/flags')
  @ApiBearerAuth()
  @Roles('admin')
  list() {
    return this.flags.list();
  }

  @Put('insights/admin/flags/:key')
  @ApiBearerAuth()
  @Roles('admin')
  @Audited('admin.flag.save')
  save(
    @Param('key') key: string,
    @Body() dto: FlagDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.flags.save(key, dto, user.id);
  }

  @Delete('insights/admin/flags/:key')
  @ApiBearerAuth()
  @Roles('admin')
  @Audited('admin.flag.remove')
  remove(@Param('key') key: string) {
    return this.flags.remove(key);
  }

  @Get('insights/admin/flags/:key/results')
  @ApiBearerAuth()
  @Roles('admin')
  @ApiOperation({ summary: 'Results of an experiment per version' })
  results(@Param('key') key: string) {
    return this.flags.results(key);
  }

  @Get('insights/admin/metrics')
  @ApiBearerAuth()
  @Roles('admin')
  @ApiOperation({ summary: 'Platform totals per day' })
  series(@Query('days') days?: string) {
    return this.metrics.series(Number(days) || 30);
  }

  @Post('insights/admin/metrics/recompute')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @Roles('admin')
  @Audited('admin.metrics.recompute')
  recompute(@Body() dto: RecomputeDto) {
    return this.metrics.computeRecent(new Date(), dto.days);
  }
}
