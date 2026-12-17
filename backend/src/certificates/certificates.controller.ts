import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CertificatesService } from './certificates.service';
import {
  CurrentUser,
  AuthUser,
} from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { isInternalTestRequest } from '../common/testing/internal-test-key';
import { Public } from '../identity/identity.decorators';
import { Audited } from '../identity/audited.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { RevokeCertificateDto } from './dto/revoke-certificate.dto';
import { OB_CONTEXT } from './open-badge';
import {
  CERTIFICATE_LINK_TTL_MS,
  signCertificateLink,
  verifyCertificateLink,
} from './download-token';

@ApiTags('Certificates')
@Controller('certificates')
export class CertificatesController {
  constructor(private readonly certificates: CertificatesService) {}

  @Get()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'My certificates' })
  mine(@CurrentUser() user: AuthUser) {
    return this.certificates.listMine(user.id);
  }

  @Get('courses/:courseId')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'My certificate for a course, or what is still needed (never creates one)',
  })
  status(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthUser,
    @Headers('x-internal-test-key') testKey?: string,
  ) {
    return this.certificates.getStatus(user.id, courseId, {
      skipPaceCheck: isInternalTestRequest(testKey),
    });
  }

  @Post('courses/:courseId')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Claim the certificate of completion for a course' })
  claim(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthUser,
    @Headers('x-internal-test-key') testKey?: string,
  ) {
    return this.certificates.claim(user.id, courseId, {
      skipPaceCheck: isInternalTestRequest(testKey),
    });
  }

  @Get(':number/download')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Download my certificate as a PDF' })
  async download(
    @Param('number') number: string,
    @CurrentUser() user: AuthUser,
  ) {
    const { buffer, filename } = await this.certificates.pdfForOwner(
      user.id,
      number,
    );
    return new StreamableFile(buffer, {
      type: 'application/pdf',
      disposition: `attachment; filename="${filename}"`,
      length: buffer.length,
    });
  }

  @Get(':number/download-link')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'A five-minute link to my certificate PDF, for opening it outside the app',
  })
  async downloadLink(
    @Param('number') number: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.certificates.assertOwner(user.id, number);
    const token = signCertificateLink(this.linkSecret, user.id, number);
    return {
      path: `/api/certificates/${encodeURIComponent(number)}/pdf?token=${encodeURIComponent(token)}`,
      expires_in: CERTIFICATE_LINK_TTL_MS / 1000,
    };
  }

  @Public()
  @Get(':number/pdf')
  @ApiOperation({ summary: 'Certificate PDF opened with a download link' })
  async pdfByLink(
    @Param('number') number: string,
    @Query('token') token: string,
  ) {
    const userId = verifyCertificateLink(this.linkSecret, token, number);
    if (!userId) throw new NotFoundException('Certificate not found');
    const { buffer, filename } = await this.certificates.pdfForOwner(
      userId,
      number,
    );
    return new StreamableFile(buffer, {
      type: 'application/pdf',
      disposition: `inline; filename="${filename}"`,
      length: buffer.length,
    });
  }

  private get linkSecret(): string {
    return process.env.JWT_SECRET ?? '';
  }

  @Public()
  @Get(':number/credential')
  @ApiOperation({
    summary:
      'The signed Open Badges 3.0 credential (VC-JWT). Add ?format=json for the decoded credential.',
  })
  async credential(
    @Param('number') number: string,
    @Query('format') format?: string,
  ) {
    const result = await this.certificates.credential(number);
    if (format === 'json') {
      return { ...result.credential, revoked: result.revoked };
    }
    return new StreamableFile(Buffer.from(result.jwt), {
      type: 'application/vc+jwt',
      disposition: `attachment; filename="${number}.jwt"`,
    });
  }

  @Public()
  @Get('verify/:number')
  @ApiOperation({ summary: 'Check a certificate by its number' })
  verify(@Param('number') number: string) {
    return this.certificates.verify(number);
  }

  @Post('admin/:number/revoke')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @Roles('admin')
  @Audited('admin.certificate.revoked', {
    targetType: 'certificate',
    targetParam: 'number',
    bodyFields: ['reason'],
  })
  @ApiOperation({ summary: 'Revoke a certificate (admin)' })
  revoke(
    @Param('number') number: string,
    @Body() dto: RevokeCertificateDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.certificates.revoke(user.id, number, dto.reason);
  }
}

/** Public issuer metadata, so credentials can be checked without asking us (OB 3.0 §8). */
@ApiTags('Certificates')
@Controller('credentials')
export class CredentialsController {
  constructor(
    private readonly certificates: CertificatesService,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @Get('issuer')
  @ApiOperation({ summary: 'Issuer profile for our Open Badges credentials' })
  issuer() {
    return this.certificates.issuer();
  }

  @Public()
  @Get('jwks.json')
  @ApiOperation({ summary: 'Public keys that sign our credentials (RFC 7517)' })
  jwks() {
    return this.certificates.jwks();
  }

  @Public()
  @Get('achievements/:courseId')
  @ApiOperation({ summary: 'The achievement a course certificate stands for' })
  async achievement(@Param('courseId', ParseUUIDPipe) courseId: string) {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, status: { in: ['published', 'archived'] } },
      select: { id: true, title: true, description: true },
    });
    if (!course) throw new NotFoundException('Achievement not found');
    const issuer = this.certificates.issuer();
    return {
      '@context': OB_CONTEXT,
      id: `${issuer.id.replace(/\/issuer$/, '')}/achievements/${course.id}`,
      type: ['Achievement'],
      achievementType: 'Course',
      name: course.title,
      description: course.description?.slice(0, 1000) || course.title,
      criteria: {
        narrative:
          'Completed every required lesson, met the watch-time requirement for video lessons, and passed every gating quiz.',
      },
      creator: { id: issuer.id, type: ['Profile'], name: issuer.name },
    };
  }
}
