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
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { memoryStorage } from 'multer';
import { PDF_MIME } from '../../export/letterhead/smartPropertiesPad';
import { CurrentUser, Public, ReqMeta, RequirePermissions } from '../../common/decorators';
import { AuthUser, RequestMeta } from '../../common/types';
import { CommitDocxImportDto, CreateEmployeeDto, EducationDto, ExperienceDto, ListEmployeesDto, UpdateEmployeeDto } from './employees.dto';
import { EmployeesService } from './employees.service';

class ImportQueryDto {
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  dryRun?: boolean;
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

@ApiTags('employees')
@ApiBearerAuth()
@Controller('employees')
export class EmployeesController {
  constructor(private readonly employees: EmployeesService) {}

  @Get()
  @RequirePermissions('employee:read')
  list(@Query() q: ListEmployeesDto, @CurrentUser() user: AuthUser) {
    return this.employees.findAll(q, user);
  }

  @Get('export')
  @RequirePermissions('employee:export')
  async export(@Query() q: ListEmployeesDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    const buf = await this.employees.exportXlsx(q, user, meta);
    return new StreamableFile(buf, { type: XLSX, disposition: 'attachment; filename="employees.xlsx"' });
  }

  @Get('import/template')
  @RequirePermissions('employee:import')
  async template() {
    return new StreamableFile(await this.employees.importTemplate(), {
      type: XLSX,
      disposition: 'attachment; filename="employee-import-template.xlsx"',
    });
  }

  @Get('import/docx-template')
  @RequirePermissions('employee:import')
  docxTemplate() {
    return new StreamableFile(this.employees.docxImportTemplate(), {
      type: DOCX,
      disposition: 'attachment; filename="Employee-List-Sample.docx"',
    });
  }

  @Post('import/docx/preview')
  @HttpCode(200)
  @RequirePermissions('employee:import')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  previewDocx(@UploadedFile() file: { buffer: Buffer; originalname: string } | undefined) {
    if (!file) throw new BadRequestException('Attach a .docx file in the "file" field');
    return this.employees.previewDocxImport(file);
  }

  @Post('import/docx/commit')
  @HttpCode(200)
  @RequirePermissions('employee:import')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  commitDocx(
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined,
    @Body() body: CommitDocxImportDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    if (!file) throw new BadRequestException('Attach a .docx file in the "file" field');
    let parsedMappings: Record<string, string> = {};
    if (body.projectMappings) {
      try {
        parsedMappings = JSON.parse(body.projectMappings);
      } catch {
        throw new BadRequestException('Invalid projectMappings JSON');
      }
    }
    return this.employees.commitDocxImport(
      file,
      {
        upsertPolicy: body.upsertPolicy ?? 'update',
        projectMappings: parsedMappings,
        applyTypoSuggestions: body.applyTypoSuggestions === true,
        defaultEmploymentType: body.defaultEmploymentType,
        defaultJoiningDate: body.defaultJoiningDate,
      },
      user,
      meta,
    );
  }

  @Post('import')
  @HttpCode(200)
  @RequirePermissions('employee:import')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  import(
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined,
    @Query() q: ImportQueryDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    if (!file) throw new BadRequestException('Attach a file in the "file" field');
    return this.employees.importFile(file, q.dryRun ?? false, user, meta);
  }

  @Post()
  @RequirePermissions('employee:create')
  create(@Body() dto: CreateEmployeeDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.employees.create(dto, user, meta);
  }

  @Get(':id')
  @RequirePermissions('employee:read')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.employees.findOne(id, user);
  }

  @Patch(':id')
  @RequirePermissions('employee:update')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEmployeeDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.employees.update(id, dto, user, meta);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('employee:delete')
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    await this.employees.remove(id, user, meta);
  }

  /** Owner (own employee record) or Admin/HR (employee:update): checked in the service. */
  @Post(':id/photo')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } }))
  uploadPhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    if (!file) throw new BadRequestException('Attach an image file in the "file" field');
    return this.employees.uploadPhoto(id, file, user, meta);
  }

  /** Owner (own employee record) or Admin/HR (employee:update): checked in the service. */
  @Delete(':id/photo')
  @HttpCode(204)
  async removePhoto(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    await this.employees.removePhoto(id, user, meta);
  }

  @Public()
  @Get(':id/photo/:file')
  @Header('Cache-Control', 'public, max-age=31536000, immutable')
  async photo(@Param('id', ParseUUIDPipe) id: string, @Param('file') file: string) {
    const { buffer, mime } = await this.employees.readPhoto(id, file);
    return new StreamableFile(buffer, { type: mime, disposition: 'inline' });
  }

  @Get(':id/cv')
  @RequirePermissions('employee:read')
  async downloadCv(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    const { buffer, filename } = await this.employees.exportCvPdf(id, user, meta);
    return new StreamableFile(buffer, { type: PDF_MIME, disposition: `attachment; filename="${filename}"` });
  }

  @Get(':id/history')
  @RequirePermissions('employee:history')
  history(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.employees.history(id, user);
  }

  @Post(':id/education')
  @RequirePermissions('employee:update')
  addEducation(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EducationDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.employees.addEducation(id, dto, u, m);
  }

  @Delete(':id/education/:rowId')
  @HttpCode(204)
  @RequirePermissions('employee:update')
  async removeEducation(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('rowId', ParseUUIDPipe) rowId: string,
    @CurrentUser() u: AuthUser,
    @ReqMeta() m: RequestMeta,
  ) {
    await this.employees.removeEducation(id, rowId, u, m);
  }

  @Post(':id/experience')
  @RequirePermissions('employee:update')
  addExperience(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ExperienceDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.employees.addExperience(id, dto, u, m);
  }

  @Delete(':id/experience/:rowId')
  @HttpCode(204)
  @RequirePermissions('employee:update')
  async removeExperience(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('rowId', ParseUUIDPipe) rowId: string,
    @CurrentUser() u: AuthUser,
    @ReqMeta() m: RequestMeta,
  ) {
    await this.employees.removeExperience(id, rowId, u, m);
  }
}
