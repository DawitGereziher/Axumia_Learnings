import {
  All,
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiConsumes,
  ApiExcludeController,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { diskStorage } from 'multer';
import { Public } from '../identity/identity.decorators';
import { Audited } from '../identity/audited.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import {
  CurrentUser,
  AuthUser,
} from '../common/decorators/current-user.decorator';
import { PackagesService, LaunchRecord, RESERVED } from './packages.service';
import { Cmi5LrsService, LrsError } from './cmi5-lrs.service';
import { scormWrapperHtml } from './scorm-wrapper';
import { contentTypeFor } from './runtime';

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

/** Instructors import packages into lessons; learners start them. */
@ApiTags('Course packages')
@Controller('lessons/:lessonId/package')
export class PackagesController {
  constructor(private readonly packages: PackagesService) {}

  @Post()
  @Roles('instructor', 'admin')
  @Audited('package.imported', {
    targetType: 'course_lesson',
    targetParam: 'lessonId',
  })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({ destination: tmpdir() }),
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Import a SCORM 1.2, SCORM 2004 or cmi5 zip into a lesson',
  })
  async importPackage(
    @CurrentUser() user: AuthUser,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    if (!file?.path)
      throw new BadRequestException('Attach the package zip as "file".');
    try {
      return await this.packages.importPackage(user.id, lessonId, file.path);
    } finally {
      await fs.rm(file.path, { force: true });
    }
  }

  @Delete()
  @Roles('instructor', 'admin')
  @Audited('package.removed', {
    targetType: 'course_lesson',
    targetParam: 'lessonId',
  })
  @ApiOperation({ summary: 'Remove the package from a lesson' })
  remove(
    @CurrentUser() user: AuthUser,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
  ) {
    return this.packages.removePackage(user.id, lessonId);
  }

  @Post('launch')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Start the lesson package and get the address to open',
  })
  launch(
    @CurrentUser() user: AuthUser,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
  ) {
    return this.packages.launch(user.id, lessonId);
  }
}

/**
 * Everything served on the content host (CONTENT_ORIGIN): package files, the SCORM run-time page
 * and the cmi5 learning record store. No Axumia session works here: each request is tied to one
 * launch by the token in its path or the cmi5 auth token.
 */
@Public()
@ApiExcludeController()
@Controller('content')
export class ContentHostController {
  constructor(
    private readonly packages: PackagesService,
    private readonly lrs: Cmi5LrsService,
  ) {}

  private assertHost(req: Request) {
    const host = this.packages.contentHost();
    if (host && req.hostname !== host) throw new NotFoundException();
  }

  /** Headers for anything the content host returns. Only the web app may frame it. */
  private frameHeaders(res: Response, csp: string) {
    res.removeHeader('X-Frame-Options');
    const ancestors = ["'self'", ...this.packages.frameAncestors()].join(' ');
    res.setHeader(
      'Content-Security-Policy',
      `${csp}; frame-ancestors ${ancestors}`,
    );
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  }

  // ── SCORM run-time ──────────────────────────────────────────────────────────

  @Get(`p/:token/${RESERVED}/scorm.html`)
  async scormPage(
    @Param('token') token: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    this.assertHost(req);
    const launch = await this.packages.resolveToken(token);
    if (launch.package.kind === 'cmi5') throw new NotFoundException();
    const start = await this.packages.scormStart(launch);
    const nonce = randomBytes(16).toString('base64');
    const file = launch.package.launch_path
      .split('/')
      .map(encodeURIComponent)
      .join('/');
    const html = scormWrapperHtml({
      title: launch.package.title,
      kind: start.kind as 'scorm12' | 'scorm2004',
      values: start.values,
      launchSrc: `../${file}${start.launchQuery ? `?${start.launchQuery}` : ''}`,
      commitUrl: 'commit',
      parentOrigins: this.packages.frameAncestors(),
      nonce,
    });
    this.frameHeaders(
      res,
      `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; frame-src 'self'; connect-src 'self'; base-uri 'none'`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(html);
  }

  @Post(`p/:token/${RESERVED}/commit`)
  @HttpCode(200)
  async scormCommit(
    @Param('token') token: string,
    @Req() req: Request,
    @Body() body: unknown,
  ) {
    this.assertHost(req);
    const launch = await this.packages.resolveToken(token);
    return this.packages.scormCommit(launch, body);
  }

  // ── cmi5 fetch URL ──────────────────────────────────────────────────────────

  @Post(`p/:token/${RESERVED}/fetch`)
  async cmi5Fetch(
    @Param('token') token: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    this.assertHost(req);
    const launch = await this.packages.resolveToken(token);
    const out = await this.packages.cmi5Fetch(launch);
    res.setHeader('Cache-Control', 'no-store');
    res.status(out.status).json(out.body);
  }

  // ── Package files ───────────────────────────────────────────────────────────

  @Get('p/:token/*path')
  async file(
    @Param('token') token: string,
    @Param('path') path: string[] | string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    this.assertHost(req);
    const launch = await this.packages.resolveToken(token);
    const segments = Array.isArray(path) ? path : String(path).split('/');
    if (segments[0] === RESERVED) throw new NotFoundException();
    const range =
      typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const stored = await this.packages.file(launch, segments, range);
    if (!stored) throw new NotFoundException();
    const type = contentTypeFor(segments[segments.length - 1]);
    this.frameHeaders(res, "object-src 'none'; base-uri 'self'");
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Length', String(stored.size));
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=600');
    if (stored.contentRange) {
      res.status(206).setHeader('Content-Range', stored.contentRange);
    }
    stored.body.on('error', () => res.destroy());
    stored.body.pipe(res);
  }

  // ── cmi5 learning record store ──────────────────────────────────────────────

  private async lrsCall(
    req: Request,
    res: Response,
    fn: (launch: LaunchRecord) => Promise<void>,
  ) {
    this.assertHost(req);
    res.setHeader('X-Experience-API-Version', '2.0.0');
    res.setHeader('Cache-Control', 'no-store');
    try {
      const launch = await this.lrs.authenticate(req.headers.authorization);
      await fn(launch);
    } catch (err) {
      if (err instanceof LrsError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      throw err;
    }
  }

  @Get('lrs/about')
  about(@Req() req: Request, @Res() res: Response) {
    this.assertHost(req);
    res.setHeader('X-Experience-API-Version', '2.0.0');
    res.json({ version: ['2.0.0', '1.0.3'] });
  }

  @All('lrs/statements')
  statements(@Req() req: Request, @Res() res: Response) {
    return this.lrsCall(req, res, async (launch) => {
      const statementId =
        typeof req.query.statementId === 'string'
          ? req.query.statementId
          : undefined;
      if (req.method === 'GET') {
        res.json(await this.lrs.getStatements(launch, statementId));
      } else if (req.method === 'PUT') {
        if (!statementId) throw new LrsError(400, 'PUT needs statementId.');
        await this.lrs.postStatements(launch, req.body, statementId);
        res.status(204).end();
      } else if (req.method === 'POST') {
        res.json(await this.lrs.postStatements(launch, req.body));
      } else {
        throw new LrsError(405, 'Method not allowed.');
      }
    });
  }

  @All('lrs/activities/state')
  state(@Req() req: Request, @Res() res: Response) {
    return this.lrsCall(req, res, async (launch) => {
      const q = req.query as Record<string, unknown>;
      if (req.method === 'GET') {
        const out = await this.lrs.getState(launch, q);
        if (out.kind === 'ids') res.json(out.ids);
        else res.type(out.contentType).send(out.body);
      } else if (req.method === 'PUT' || req.method === 'POST') {
        const body = await readBody(req, 64 * 1024 + 1);
        await this.lrs.putState(
          launch,
          q,
          body,
          String(req.headers['content-type'] ?? 'application/octet-stream'),
          req.method === 'POST',
        );
        res.status(204).end();
      } else if (req.method === 'DELETE') {
        await this.lrs.deleteState(launch, q);
        res.status(204).end();
      } else {
        throw new LrsError(405, 'Method not allowed.');
      }
    });
  }

  @All('lrs/agents/profile')
  agentProfile(@Req() req: Request, @Res() res: Response) {
    // cmi5LearnerPreferences: none kept, which cmi5 allows (the AU uses its own defaults).
    return this.lrsCall(req, res, () => {
      if (req.method === 'GET')
        res.status(404).json({ error: 'No learner preferences.' });
      else throw new LrsError(403, 'Learner preferences are read-only.');
      return Promise.resolve();
    });
  }
}

/** The raw request body: the copy Nest kept for JSON, or the unread stream for other types. */
async function readBody(req: Request, max: number): Promise<Buffer> {
  const kept = (req as Request & { rawBody?: Buffer }).rawBody;
  if (Buffer.isBuffer(kept)) return kept;
  if (typeof req.body === 'string') return Buffer.from(req.body);
  if (!req.readable) return Buffer.alloc(0);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > max) throw new LrsError(413, 'The document is too large.');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}
