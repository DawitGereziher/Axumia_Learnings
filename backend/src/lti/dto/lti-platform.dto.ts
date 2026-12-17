import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

const URL_OPTS = {
  require_tld: false,
  require_protocol: true,
  protocols: ['https', 'http'],
};

export class CreateLtiPlatformDto {
  @IsString() @Length(1, 200) name!: string;
  /** The platform's issuer (`iss`), exactly as it appears in its id_tokens. */
  @IsString() @Length(1, 500) issuer!: string;
  @IsString() @Length(1, 255) client_id!: string;
  @IsUrl(URL_OPTS) @MaxLength(2048) auth_login_url!: string;
  @IsUrl(URL_OPTS) @MaxLength(2048) auth_token_url!: string;
  @IsUrl(URL_OPTS) @MaxLength(2048) jwks_url!: string;
  @IsOptional() @IsString() @MaxLength(2048) token_audience?: string;
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @Length(1, 255, { each: true })
  deployment_ids!: string[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  course_ids?: string[];
}

export class UpdateLtiPlatformDto {
  @IsOptional() @IsString() @Length(1, 200) name?: string;
  @IsOptional() @IsUrl(URL_OPTS) @MaxLength(2048) auth_login_url?: string;
  @IsOptional() @IsUrl(URL_OPTS) @MaxLength(2048) auth_token_url?: string;
  @IsOptional() @IsUrl(URL_OPTS) @MaxLength(2048) jwks_url?: string;
  @IsOptional() @IsString() @MaxLength(2048) token_audience?: string;
  @IsOptional() @IsBoolean() is_active?: boolean;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @Length(1, 255, { each: true })
  deployment_ids?: string[];
}

export class LicenceCourseDto {
  @IsUUID('4') course_id!: string;
}

export class SessionCodeDto {
  @IsString() @Length(20, 100) code!: string;
}

export class DeepLinkPickDto {
  @IsUUID('4') courseId!: string;
  @IsOptional() @IsUUID('4') lessonId?: string;
}

export class DeepLinkResponseDto {
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => DeepLinkPickDto)
  picks!: DeepLinkPickDto[];
}
