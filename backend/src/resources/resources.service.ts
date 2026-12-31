import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import type { CreateResourceDto } from './dto/create-resource.dto';

export interface ResourceQuery {
  search?: string;
  category?: string;
  language?: string;
  page?: number;
  limit?: number;
}

@Injectable()
export class ResourcesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async findAll(query: ResourceQuery) {
    const { search = '', category, language, page = 1, limit = 20 } = query;
    const skip = (page - 1) * limit;

    const where: any = { is_active: true };

    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (category && category !== 'all') where.category = category;
    if (language) where.language = language;

    const [data, total] = await Promise.all([
      this.prisma.resource.findMany({
        where,
        orderBy: { created_at: 'desc' },
        skip,
        take: Number(limit),
      }),
      this.prisma.resource.count({ where }),
    ]);

    return {
      data,
      meta: {
        total,
        page: Number(page),
        limit: Number(limit),
        pages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Counts the download and returns where to fetch the file: web links as they are, files in
   * storage (R2 keys) as a short-lived presigned URL. 404 for a missing, removed or file-less resource.
   */
  async download(id: string) {
    const resource = await this.prisma.resource.findUnique({ where: { id } });
    if (!resource || !resource.is_active) {
      throw new NotFoundException('Resource not found');
    }
    const url = await this.fileUrl(resource.file_url);
    if (!url) throw new NotFoundException('This resource has no file yet');

    await this.prisma.resource.update({
      where: { id },
      data: { downloads: { increment: 1 } },
    });
    return {
      id: resource.id,
      title: resource.title,
      file_type: resource.file_type,
      url,
    };
  }

  /** A web link as it is; a storage key presigned; nothing for an empty or placeholder value. */
  private async fileUrl(fileUrl: string | null | undefined) {
    const value = (fileUrl ?? '').trim();
    if (!value || value === '#') return null;
    if (/^https?:\/\//i.test(value)) return value;
    if (value.includes('..') || value.startsWith('/')) return null;
    return this.storage.getSignedUrl(value);
  }

  async create(dto: CreateResourceDto) {
    return this.prisma.resource.create({ data: dto });
  }

  async remove(id: string) {
    return this.prisma.resource.update({
      where: { id },
      data: { is_active: false },
    });
  }
}
