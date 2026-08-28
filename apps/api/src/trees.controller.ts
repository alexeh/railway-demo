import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Request, Response } from 'express';
import { TreesService, type Tree } from './trees.service';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

@Controller('trees')
export class TreesController {
  constructor(private readonly trees: TreesService) {}

  @Get()
  async list(@Req() request: Request): Promise<{ trees: Tree[]; ms: number }> {
    return this.trees.list(this.baseUrl(request));
  }

  @Get('search')
  async search(
    @Query('q') q: string | undefined,
    @Req() request: Request,
  ): Promise<{ trees: Tree[]; query: string; cached: boolean; ms: number }> {
    return this.trees.search(q, this.baseUrl(request));
  }

  @Post()
  @HttpCode(201)
  async create(
    @Body() body: unknown,
    @Req() request: Request,
  ): Promise<{ tree: Tree }> {
    return { tree: await this.trees.create(body, this.baseUrl(request)) };
  }

  @Post(':id/photo')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_PHOTO_BYTES, files: 1 },
    }),
  )
  async uploadPhoto(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() request: Request,
  ): Promise<{ tree: Tree }> {
    return {
      tree: await this.trees.attachPhoto(id, file, this.baseUrl(request)),
    };
  }

  @Get(':id/photo')
  async downloadPhoto(
    @Param('id') id: string,
    @Res() response: Response,
  ): Promise<void> {
    response.redirect(302, await this.trees.photoUrl(id));
  }

  private baseUrl(request: Request): string {
    const proto = this.firstHeader(request, 'x-forwarded-proto') ?? 'http';
    const host =
      this.firstHeader(request, 'x-forwarded-host') ??
      request.headers.host ??
      'localhost';
    return `${proto}://${host}`;
  }

  private firstHeader(request: Request, name: string): string | undefined {
    const raw = request.headers[name];
    const value = Array.isArray(raw) ? raw[0] : raw;
    const first = value?.split(',')[0]?.trim();
    return first !== undefined && first.length > 0 ? first : undefined;
  }
}
