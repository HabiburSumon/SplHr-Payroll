import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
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
import {
  CreateMovementLogDto,
  ExportMovementBillDto,
  ExportMovementPayrollDto,
  ListMovementsDto,
  SaveTransportRuleDto,
  UpdateMovementLogDto,
  UpdateTransportRuleDto,
} from './movement.dto';
import { MovementsService } from './movement.service';

@ApiTags('Movement & Conveyance')
@ApiBearerAuth()
@Controller('movements')
export class MovementsController {
  constructor(private readonly service: MovementsService) {}

  @Get('context')
  @RequirePermissions('movement:read')
  @ApiOperation({ summary: 'Get employee auto-fill details, designation transport policy, and project list' })
  context(@CurrentUser() user: AuthUser, @Query('employeeId') employeeId?: string) {
    return this.service.getContext(user, employeeId);
  }

  // ==================== Designation Transport Mode Rules ====================

  @Get('rules')
  @RequirePermissions('movement:read')
  listRules() {
    return this.service.listRules();
  }

  @Post('rules')
  @RequirePermissions('movement:write')
  createRule(@CurrentUser() user: AuthUser, @Body() dto: SaveTransportRuleDto, @ReqMeta() meta: RequestMeta) {
    return this.service.createRule(dto, user, meta);
  }

  @Patch('rules/:id')
  @RequirePermissions('movement:write')
  updateRule(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTransportRuleDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.updateRule(id, dto, user, meta);
  }

  @Delete('rules/:id')
  @HttpCode(204)
  @RequirePermissions('movement:write')
  async deleteRule(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ReqMeta() meta: RequestMeta) {
    await this.service.deleteRule(id, user, meta);
  }

  // ==================== Supporting Receipt Attachments ====================

  @Post('attachments')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  uploadAttachment(
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    if (!file) throw new BadRequestException('Attach a supporting document in the "file" field');
    return this.service.uploadAttachment(file, user);
  }

  @Public()
  @Get('attachments/:file')
  async getAttachment(@Param('file') file: string) {
    const { buffer, mime } = await this.service.readAttachment(file);
    return new StreamableFile(buffer, { type: mime, disposition: 'inline' });
  }

  // ==================== Summary & Exports ====================

  @Get('summary')
  @RequirePermissions('movement:read')
  summary(@CurrentUser() user: AuthUser, @Query() query: ListMovementsDto) {
    return this.service.getMonthlySummary(query, user);
  }

  @Get('export/payroll')
  @RequirePermissions('movement:export')
  async exportPayroll(@CurrentUser() user: AuthUser, @Query() query: ExportMovementPayrollDto, @ReqMeta() meta: RequestMeta) {
    const { buf, type, filename } = await this.service.exportPayrollSheet(query, user, meta);
    return new StreamableFile(buf, { type, disposition: `attachment; filename="${filename}"` });
  }

  @Get('export/bill')
  @RequirePermissions('movement:export')
  async exportBill(@CurrentUser() user: AuthUser, @Query() query: ExportMovementBillDto, @ReqMeta() meta: RequestMeta) {
    const { buf, type, filename } = await this.service.exportBillPdf(query, user, meta);
    return new StreamableFile(buf, { type, disposition: `attachment; filename="${filename}"` });
  }

  // ==================== Movement Logs (Direct Submission) ====================

  @Get()
  @RequirePermissions('movement:read')
  list(@CurrentUser() user: AuthUser, @Query() query: ListMovementsDto) {
    return this.service.listLogs(query, user);
  }

  @Post()
  @RequirePermissions('movement:write')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateMovementLogDto, @ReqMeta() meta: RequestMeta) {
    return this.service.createLog(user, dto, meta);
  }

  @Get(':id')
  @RequirePermissions('movement:read')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getLog(id, user);
  }

  @Patch(':id')
  @RequirePermissions('movement:write')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMovementLogDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.updateLog(user, id, dto, meta);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('movement:write')
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ReqMeta() meta: RequestMeta) {
    await this.service.deleteLog(user, id, meta);
  }
}
