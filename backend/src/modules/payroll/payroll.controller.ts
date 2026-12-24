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
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { CurrentUser, ReqMeta, RequirePermissions } from '../../common/decorators';
import { AuthUser, RequestMeta } from '../../common/types';
import {
  AssignSalaryStructureDto,
  BulkAssignSalaryDto,
  CreatePayRunDto,
  ImportAdjustmentsQueryDto,
  LetterheadQueryDto,
  ListPayRunsDto,
  ListPayslipsDto,
  ListStructuresDto,
  PayRunExportQueryDto,
  PayrollReportQueryDto,
  SaveGradeScaleDto,
  SavePayComponentDto,
  TransitionPayRunDto,
  UpdatePayComponentDto,
  UpdatePayrollSettingsDto,
  UpdatePayslipAdjustmentsDto,
  UpdatePayslipFormulaDto,
} from './payroll.dto';
import { PayrollService } from './payroll.service';

@ApiTags('Payroll')
@ApiBearerAuth()
@Controller('payroll')
export class PayrollController {
  constructor(private readonly service: PayrollService) {}

  // ==================== Overview ====================

  @Get('overview')
  @RequirePermissions('payroll:read')
  @ApiOperation({ summary: 'Payroll KPI summary cards & latest run' })
  overview() {
    return this.service.overview();
  }

  // ==================== Formula Settings (60/30/10/7/30) ====================

  @Get('settings')
  @RequirePermissions('payroll:read')
  getSettings() {
    return this.service.getSettings();
  }

  @Put('settings')
  @RequirePermissions('payroll:write')
  updateSettings(@Body() dto: UpdatePayrollSettingsDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.service.updateSettings(dto, user, meta);
  }

  // ==================== Pay Components ====================

  @Get('components')
  @RequirePermissions('payroll:read')
  listComponents(@Query('activeOnly') activeOnly?: string) {
    return this.service.listComponents(activeOnly !== 'true');
  }

  @Post('components')
  @RequirePermissions('payroll:write')
  createComponent(@Body() dto: SavePayComponentDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.service.createComponent(dto, user, meta);
  }

  @Patch('components/:id')
  @RequirePermissions('payroll:write')
  updateComponent(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePayComponentDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.updateComponent(id, dto, user, meta);
  }

  @Delete('components/:id')
  @HttpCode(204)
  @RequirePermissions('payroll:write')
  async deleteComponent(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    await this.service.deleteComponent(id, user, meta);
  }

  // ==================== Grade Salary Scales ====================

  @Get('grade-scales')
  @RequirePermissions('payroll:read')
  listGradeScales() {
    return this.service.listGradeScales();
  }

  @Put('grade-scales/:gradeId')
  @RequirePermissions('payroll:write')
  upsertGradeScale(
    @Param('gradeId', ParseUUIDPipe) gradeId: string,
    @Body() dto: SaveGradeScaleDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.upsertGradeScale(gradeId, dto, user, meta);
  }

  // ==================== Salary Structures ====================

  @Get('structures')
  @RequirePermissions('payroll:read')
  listStructures(@Query() q: ListStructuresDto, @CurrentUser() user: AuthUser) {
    return this.service.listStructures(q, user);
  }

  @Get('structures/employee/:employeeId')
  @RequirePermissions('payroll:read')
  employeeHistory(@Param('employeeId', ParseUUIDPipe) employeeId: string, @CurrentUser() user: AuthUser) {
    return this.service.getEmployeeStructureHistory(employeeId, user);
  }

  @Post('structures')
  @RequirePermissions('payroll:write')
  assignStructure(@Body() dto: AssignSalaryStructureDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.service.assignStructure(dto, user, meta);
  }

  @Post('structures/bulk')
  @HttpCode(200)
  @RequirePermissions('payroll:write')
  bulkAssign(@Body() dto: BulkAssignSalaryDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.service.bulkAssignStructures(dto, user, meta);
  }

  // ==================== Pay Runs ====================

  @Get('pay-runs')
  @RequirePermissions('payroll:read')
  listPayRuns(@Query() q: ListPayRunsDto, @CurrentUser() user: AuthUser) {
    return this.service.listPayRuns(q, user);
  }

  @Post('pay-runs')
  @RequirePermissions('payroll:write')
  createPayRun(@Body() dto: CreatePayRunDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.service.createPayRun(dto, user, meta);
  }

  @Get('pay-runs/:id')
  @RequirePermissions('payroll:read')
  getPayRun(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.service.getPayRun(id, user);
  }

  @Delete('pay-runs/:id')
  @HttpCode(204)
  @RequirePermissions('payroll:write')
  async deletePayRun(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    await this.service.deletePayRun(id, user, meta);
  }

  @Post('pay-runs/:id/submit-review')
  @HttpCode(200)
  @RequirePermissions('payroll:write')
  submitReview(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionPayRunDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.transitionPayRun(id, 'under_review', dto, user, meta);
  }

  @Post('pay-runs/:id/reopen')
  @HttpCode(200)
  @RequirePermissions('payroll:write')
  reopen(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionPayRunDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.transitionPayRun(id, 'draft', dto, user, meta);
  }

  @Post('pay-runs/:id/approve')
  @HttpCode(200)
  @RequirePermissions('payroll:approve')
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionPayRunDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.transitionPayRun(id, 'approved', dto, user, meta);
  }

  @Post('pay-runs/:id/mark-paid')
  @HttpCode(200)
  @RequirePermissions('payroll:approve')
  markPaid(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionPayRunDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.transitionPayRun(id, 'paid', dto, user, meta);
  }

  @Post('pay-runs/:id/lock')
  @HttpCode(200)
  @RequirePermissions('payroll:approve')
  lock(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionPayRunDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.transitionPayRun(id, 'locked', dto, user, meta);
  }

  @Post('pay-runs/:id/import-adjustments')
  @HttpCode(200)
  @RequirePermissions('payroll:write')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  importAdjustments(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined,
    @Query() q: ImportAdjustmentsQueryDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    if (!file) throw new BadRequestException('Attach a CSV or Excel file in the "file" field');
    return this.service.importAdjustments(id, file, q.dryRun ?? false, user, meta);
  }

  // ==================== Payslips ====================

  @Get('payslips')
  @RequirePermissions('payroll:read')
  listPayslips(@Query() q: ListPayslipsDto, @CurrentUser() user: AuthUser) {
    return this.service.listPayslips(q, user);
  }

  @Get('payslips/:id')
  @RequirePermissions('payroll:read')
  getPayslip(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.service.getPayslip(id, user);
  }

  @Patch('payslips/:id/adjustments')
  @RequirePermissions('payroll:write')
  adjustPayslip(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePayslipAdjustmentsDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.updatePayslipAdjustments(id, dto, user, meta);
  }

  @Patch('payslips/:id/formula')
  @RequirePermissions('payroll:write')
  updatePayslipFormula(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePayslipFormulaDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.updatePayslipFormula(id, dto, user, meta);
  }

  // ==================== Pay Run Specialized Exports ====================

  @Get('pay-runs/:id/export/project-wise')
  @RequirePermissions('payroll:export')
  async exportProjectWise(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: PayRunExportQueryDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    const { buf, type, filename } = await this.service.exportProjectWise(id, q.format === 'pdf' ? 'pdf' : 'xlsx', q.letterhead !== false, user, meta);
    return new StreamableFile(buf, { type, disposition: `attachment; filename="${filename}"` });
  }

  @Get('pay-runs/:id/export/beftn')
  @RequirePermissions('payroll:export')
  async exportBeftn(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: PayRunExportQueryDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    const { buf, type, filename } = await this.service.exportBeftn(id, q.format === 'csv' ? 'csv' : 'xlsx', user, meta);
    return new StreamableFile(buf, { type, disposition: `attachment; filename="${filename}"` });
  }

  @Get('pay-runs/:id/export/cash')
  @RequirePermissions('payroll:export')
  async exportCash(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: PayRunExportQueryDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    const { buf, type, filename } = await this.service.exportCashSheet(id, q.format === 'pdf' ? 'pdf' : 'xlsx', q.letterhead !== false, user, meta);
    return new StreamableFile(buf, { type, disposition: `attachment; filename="${filename}"` });
  }

  @Get('payslips/:id/pdf')
  @RequirePermissions('payroll:read')
  async payslipPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: LetterheadQueryDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    const { buf, type, filename } = await this.service.exportPayslipPdf(id, q, user, meta);
    return new StreamableFile(buf, { type, disposition: `attachment; filename="${filename}"` });
  }

  @Get('payslips/:id/docx')
  @RequirePermissions('payroll:read')
  async payslipDocx(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: LetterheadQueryDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    const { buf, type, filename } = await this.service.exportPayslipDocx(id, q, user, meta);
    return new StreamableFile(buf, { type, disposition: `attachment; filename="${filename}"` });
  }

  // ==================== Reports & Exports ====================

  @Get('reports/export')
  @RequirePermissions('payroll:export')
  async exportReport(@Query() q: PayrollReportQueryDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    const { buf, type, filename } = await this.service.exportReport(q, user, meta);
    return new StreamableFile(buf, { type, disposition: `attachment; filename="${filename}"` });
  }
}
