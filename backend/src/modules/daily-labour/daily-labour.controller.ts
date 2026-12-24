import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { CurrentUser, Public, ReqMeta, RequirePermissions } from '../../common/decorators';
import { AuthUser, RequestMeta } from '../../common/types';
import { CreateDailyLabourDto, ExportDailyLabourDto, ListDailyLabourDto, UpdateDailyLabourDto } from './daily-labour.dto';
import { DailyLabourService } from './daily-labour.service';

@ApiTags('Daily Labour Status')
@ApiBearerAuth()
@Controller('daily-labour')
export class DailyLabourController {
  constructor(private readonly service: DailyLabourService) {}

  @Post('attachments')
  @HttpCode(200)
  @RequirePermissions('labour:write')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  uploadImage(
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    if (!file) throw new BadRequestException('Attach an image file in the "file" field');
    return this.service.uploadImage(file, user);
  }

  @Public()
  @Get('attachments/:file')
  @Header('Cache-Control', 'public, max-age=31536000, immutable')
  async getImage(@Param('file') file: string) {
    const { buffer, mime } = await this.service.readImage(file);
    return new StreamableFile(buffer, { type: mime, disposition: 'inline' });
  }

  @Get('projects')
  @RequirePermissions('labour:read')
  @ApiOperation({ summary: 'List distinct project names for autocomplete & filtering' })
  projects() {
    return this.service.listProjects();
  }

  @Get('departments')
  @RequirePermissions('labour:read')
  @ApiOperation({ summary: 'List active departments for daily labour reports' })
  departments() {
    return this.service.listDepartments();
  }

  @Get('export')
  @RequirePermissions('labour:read')
  @ApiOperation({ summary: 'Export month-end daily labour summary (.xlsx or .pdf)' })
  async exportSummary(
    @Query() q: ExportDailyLabourDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    const { buf, type, filename } = await this.service.exportMonthlySummary(q, user, meta);
    return new StreamableFile(buf, { type, disposition: `attachment; filename="${filename}"` });
  }

  @Get()
  @RequirePermissions('labour:read')
  list(@Query() q: ListDailyLabourDto) {
    return this.service.list(q);
  }

  @Get(':id')
  @RequirePermissions('labour:read')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.getOne(id);
  }

  @Post()
  @RequirePermissions('labour:write')
  create(@Body() dto: CreateDailyLabourDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.service.create(dto, user, meta);
  }

  @Patch(':id')
  @RequirePermissions('labour:write')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDailyLabourDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.update(id, dto, user, meta);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('labour:write')
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    await this.service.remove(id, user, meta);
  }
}
