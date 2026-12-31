import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Roles } from '../common/decorators/roles.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { Audited } from '../identity/audited.decorator';
import { ExamsService } from './exams.service';

class StartDto {
  @IsUUID() blueprint_id!: string;
  @IsOptional() @IsString() @Length(4, 16) supervision_code?: string;
}

class AnswersDto {
  @IsObject() answers!: Record<string, string>;
}

class SubmitDto {
  @IsOptional() @IsObject() answers?: Record<string, string>;
}

class SectionDto {
  @IsOptional() @IsUUID() skill_id?: string;
  @IsOptional() @IsString() @MaxLength(120) skill_slug?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(200) count!: number;
}

class BlueprintDto {
  @Matches(/^[a-z0-9][a-z0-9-]{1,78}$/) slug!: string;
  @IsString() @Length(3, 200) title!: string;
  @IsOptional() @IsString() @MaxLength(200) title_am?: string | null;
  @IsIn(['natural', 'social', 'common']) stream!: string;
  @IsString() @Length(2, 60) subject!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(12) grade?: number;
  @Type(() => Number) @IsInt() @Min(5) @Max(300) duration_min!: number;
  @Type(() => Number) @IsInt() @Min(5) @Max(200) question_count!: number;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => SectionDto)
  sections?: SectionDto[];
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pass_percent?: number;
  @IsOptional() @IsIn(['draft', 'published', 'archived']) status?: string;
  @IsOptional() @IsString() @MaxLength(300) format_note?: string | null;
}

class ImportDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => BlueprintDto)
  blueprints!: BlueprintDto[];
}

class StatusDto {
  @IsIn(['draft', 'published', 'archived']) status!: string;
}

@ApiTags('exams')
@ApiBearerAuth()
@Controller('exams')
export class ExamsController {
  constructor(private readonly exams: ExamsService) {}

  @Get()
  @ApiOperation({
    summary: 'Published mock exams, with my best and last results',
  })
  list(@CurrentUser() user: AuthUser) {
    return this.exams.list(user.id);
  }

  @Get('history')
  history(@CurrentUser() user: AuthUser) {
    return this.exams.history(user.id);
  }

  @Get('admin/blueprints')
  @Roles('admin')
  adminList() {
    return this.exams.adminList();
  }

  @Put('admin/blueprints')
  @Roles('admin')
  @Audited('exam.blueprints_imported')
  @ApiOperation({ summary: 'Add or update exam blueprints by slug (admin)' })
  upsert(@Body() dto: ImportDto) {
    return this.exams.upsert(dto.blueprints);
  }

  @Patch('admin/blueprints/:id/status')
  @Roles('admin')
  @Audited('exam.blueprint_status', {
    targetType: 'exam_blueprint',
    targetParam: 'id',
  })
  setStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: StatusDto) {
    return this.exams.setStatus(id, dto.status);
  }

  @Get('org/:orgId/results')
  @ApiOperation({
    summary:
      "Mock results of an organisation's members (its owners and admins)",
  })
  orgResults(
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.exams.orgResults(user.id, orgId);
  }

  @Post('attempts')
  @ApiOperation({ summary: 'Start a timed mock exam, or resume the open one' })
  start(@Body() dto: StartDto, @CurrentUser() user: AuthUser) {
    return this.exams.start(
      user.id,
      dto.blueprint_id,
      new Date(),
      dto.supervision_code,
    );
  }

  @Get('attempts/:id')
  view(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.exams.view(user.id, id);
  }

  @Put('attempts/:id/answers')
  @ApiOperation({ summary: 'Save answers while the exam is open' })
  save(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AnswersDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.exams.save(user.id, id, dto.answers);
  }

  @Post('attempts/:id/submit')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.exams.submit(user.id, id, dto.answers ?? {});
  }

  @Get('attempts/:id/result')
  result(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.exams.result(user.id, id);
  }

  @Get(':slug')
  @ApiOperation({
    summary: 'One mock exam, with my predicted score and study plan',
  })
  detail(@Param('slug') slug: string, @CurrentUser() user: AuthUser) {
    return this.exams.detail(user.id, slug);
  }
}
