import {
  Controller,
  Get,
  Header,
  ParseUUIDPipe,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { XapiService } from './xapi.service';
import { XAPI_VERSION } from './xapi-statements';

const pageQuery = (limit?: string) => {
  const n = limit ? Number(limit) : undefined;
  return n !== undefined && Number.isFinite(n) ? n : undefined;
};

@ApiTags('Learning records (xAPI)')
@ApiBearerAuth()
@Controller('xapi')
export class XapiController {
  constructor(private readonly xapi: XapiService) {}

  @Get('statements')
  @Header('X-Experience-API-Version', XAPI_VERSION)
  @ApiOperation({
    summary: 'My learning record as xAPI 2.0 statements (StatementResult)',
  })
  @ApiQuery({ name: 'before', required: false })
  @ApiQuery({ name: 'limit', required: false })
  mine(
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Query('before') before?: string,
    @Query('limit') limit?: string,
  ) {
    return this.xapi.page(
      { user_id: user.id },
      { before, limit: pageQuery(limit), baseUrl: fullUrl(req) },
    );
  }
}

@ApiTags('Learning records (xAPI)')
@ApiBearerAuth()
@Roles('admin')
@Controller('admin/xapi')
export class XapiAdminController {
  constructor(private readonly xapi: XapiService) {}

  @Get('statements')
  @Header('X-Experience-API-Version', XAPI_VERSION)
  @ApiOperation({ summary: 'xAPI statements for one course' })
  course(
    @Req() req: Request,
    @Query('courseId', ParseUUIDPipe) courseId: string,
    @Query('before') before?: string,
    @Query('limit') limit?: string,
  ) {
    return this.xapi.page(
      { course_id: courseId },
      { before, limit: pageQuery(limit), baseUrl: fullUrl(req) },
    );
  }
}

function fullUrl(req: Request): string {
  return `http://localhost${req.originalUrl}`;
}
