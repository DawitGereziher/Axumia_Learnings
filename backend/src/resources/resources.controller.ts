import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Query,
  Body,
  Res,
  HttpCode,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { Response } from 'express';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { DAuthGuard } from '../common/guards/d-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { ResourcesService } from './resources.service';
import { CreateResourceDto } from './dto/create-resource.dto';
import { Public } from '../identity/identity.decorators';
import { Audited } from '../identity/audited.decorator';

@ApiTags('Resources')
@Controller('resources')
export class ResourcesController {
  constructor(private readonly svc: ResourcesService) {}

  /**
   * GET /api/resources?search=&category=&language=&page=&limit=
   * Public browsing — no auth required.
   */
  @Public()
  @Get()
  @ApiOperation({ summary: 'Browse resources (public)' })
  async list(
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('language') language?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.svc.findAll({
      search,
      category,
      language,
      page: Number(page) || 1,
      limit: Number(limit) || 20,
    });
  }

  /**
   * GET /api/resources/:id/download
   * Auth required — prevents anonymous download tracking manipulation
   * and allows future gating on paid resources.
   */
  @Get(':id/download')
  @ApiBearerAuth()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary:
      'Count a download and get the file link: { url } (a presigned URL for stored files); ?redirect=true redirects instead',
  })
  async download(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('redirect') redirect: string | undefined,
    @Res() res: Response,
  ) {
    const result = await this.svc.download(id);
    res.setHeader('Cache-Control', 'no-store');
    if (redirect === 'true' || redirect === '1') {
      return res.redirect(result.url);
    }
    return res.json(result);
  }

  /**
   * POST /api/resources
   * Admin-only — only admins may publish new resource entries.
   */
  @Post()
  @Audited('admin.resource.created', {
    targetType: 'resource',
    bodyFields: ['title'],
  })
  @HttpCode(201)
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: '[Admin] Create a new resource entry' })
  async create(@Body() body: CreateResourceDto) {
    return this.svc.create(body);
  }

  /**
   * DELETE /api/resources/:id
   * Admin-only soft delete — never hard-deletes.
   */
  @Delete(':id')
  @Audited('admin.resource.deleted', {
    targetType: 'resource',
    targetParam: 'id',
  })
  @ApiBearerAuth()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: '[Admin] Soft-delete a resource' })
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.remove(id);
  }
}
