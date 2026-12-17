import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

export const RESOURCE_CATEGORIES = [
  'amharic',
  'english',
  'oromiffa',
  'tigrinya',
  'grade12',
  'sat',
  'it',
  'business',
  'other',
] as const;

export class CreateResourceDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsIn(RESOURCE_CATEGORIES)
  category!: (typeof RESOURCE_CATEGORIES)[number];

  /** An https link, or the key of a file uploaded to the private bucket's "resource/" folder */
  @IsString()
  @MaxLength(1000)
  @Matches(/^(https?:\/\/\S+|resource\/[^\s]+)$/, {
    message:
      'file_url must be an http(s) link or a key in the "resource/" folder',
  })
  file_url!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  file_size?: number;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  file_type?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  language?: string;
}
