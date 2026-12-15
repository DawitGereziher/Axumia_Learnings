import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { StorageBucket } from '../storage.service';
import { UPLOAD_FOLDERS, type UploadFolder } from '../upload-policy';

export class UploadUrlDto {
  @ApiProperty({ enum: ['public', 'private'] })
  @IsIn(['public', 'private'])
  bucket: StorageBucket;

  @ApiProperty({ example: 'image/jpeg' })
  @IsString()
  @MaxLength(150)
  contentType: string;

  @ApiProperty({ enum: UPLOAD_FOLDERS })
  @IsIn(UPLOAD_FOLDERS as unknown as string[])
  folder: UploadFolder;

  @ApiProperty({ example: 'photo.jpg' })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  fileName: string;
}

export class UploadFileDto {
  @ApiPropertyOptional({ enum: ['public', 'private'] })
  @IsOptional()
  @IsIn(['public', 'private'])
  bucket?: StorageBucket;

  @ApiPropertyOptional({ enum: UPLOAD_FOLDERS })
  @IsOptional()
  @IsIn(UPLOAD_FOLDERS as unknown as string[])
  folder?: UploadFolder;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  fileName?: string;
}
