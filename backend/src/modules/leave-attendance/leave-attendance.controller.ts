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
  ApproveRejectLeaveDto,
  AttendanceSummaryDto,
  BiometricImportDto,
  BulkAssignShiftDto,
  BulkAttendanceDto,
  BulkLeaveBalanceDto,
  CreateAttendanceRecordDto,
  CreateCorrectionDto,
  CreateDelegationDto,
  CreateLeaveRequestDto,
  CreateMyLeaveRequestDto,
  CreateOvertimeRequestDto,
  CreateShiftSwapDto,
  ListAttendanceRecordsDto,
  ListLeaveRequestsDto,
  ProvisionYearBalancesDto,
  ReportFilterDto,
  ReviewDecisionDto,
  SaveHolidayDto,
  SaveLeaveTypeConfigDto,
  SaveOvertimeRuleDto,
  SaveShiftDto,
  UpdateAttendanceRecordDto,
  UpdateHolidayDto,
  UpdateLeaveBalanceDto,
  UpdateLeaveRequestDto,
  UpdateLeaveTypeConfigDto,
  UpdateOvertimeRuleDto,
  UpdateShiftDto,
  WebCheckDto,
} from './leave-attendance.dto';
import { LeaveAttendanceService } from './leave-attendance.service';

@ApiTags('Leave & Attendance')
@ApiBearerAuth()
@Controller('leave-attendance')
export class LeaveAttendanceController {
  constructor(private readonly service: LeaveAttendanceService) {}

  // ==================== Self-Service (My Leave & Attendance) ====================

  @Get('my/leave-requests')
  @ApiOperation({ summary: "Get current user's leave requests" })
  myLeaveRequests(@CurrentUser() user: AuthUser, @Query() query: ListLeaveRequestsDto) {
    if (!user.employeeId) return { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } };
    return this.service.listLeaveRequests({ ...query, employeeId: user.employeeId }, user);
  }

  @Get('my/leave-balances')
  @ApiOperation({ summary: "Get current user's leave balances" })
  myLeaveBalances(@CurrentUser() user: AuthUser, @Query('year') year?: string) {
    if (!user.employeeId) return [];
    return this.service.getBalances(user.employeeId, year ? parseInt(year, 10) : undefined, user);
  }

  @Get('my/attendance')
  @ApiOperation({ summary: "Get current user's attendance records" })
  myAttendance(@CurrentUser() user: AuthUser, @Query() query: ListAttendanceRecordsDto) {
    if (!user.employeeId) return { data: [], meta: { page: 1, limit: 50, total: 0, totalPages: 0 } };
    return this.service.listAttendance({ ...query, employeeId: user.employeeId }, user);
  }

  @Post('my/leave-requests')
  @ApiOperation({ summary: 'Submit a leave request for current user' })
  myCreateLeaveRequest(@CurrentUser() user: AuthUser, @Body() dto: CreateMyLeaveRequestDto, @ReqMeta() meta: RequestMeta) {
    if (!user.employeeId) throw new BadRequestException('Your user login is not linked to an employee profile');
    return this.service.createLeaveRequest(user, { ...dto, employeeId: user.employeeId }, meta);
  }

  @Post('my/check-in')
  @HttpCode(200)
  @ApiOperation({ summary: 'Web check-in for current user (ATT-01 / ATT-04)' })
  webCheckIn(@CurrentUser() user: AuthUser, @Body() dto: WebCheckDto, @ReqMeta() meta: RequestMeta) {
    return this.service.webCheckIn(user, dto, meta);
  }

  @Post('my/check-out')
  @HttpCode(200)
  @ApiOperation({ summary: 'Web check-out for current user (ATT-01 / ATT-04)' })
  webCheckOut(@CurrentUser() user: AuthUser, @Body() dto: WebCheckDto, @ReqMeta() meta: RequestMeta) {
    return this.service.webCheckOut(user, dto, meta);
  }

  // ==================== Attachments (LVA-01) ====================

  @Post('attachments')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1 } }))
  uploadAttachment(
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    if (!file) throw new BadRequestException('Attach a file in the "file" field');
    return this.service.uploadAttachment(file, user);
  }

  @Public()
  @Get('attachments/:file')
  async getAttachment(@Param('file') file: string) {
    const { buffer, mime } = await this.service.readAttachment(file);
    return new StreamableFile(buffer, { type: mime, disposition: 'inline' });
  }

  // ==================== Leave Type Configurations (B.5) ====================

  @Get('leave-types')
  listLeaveTypes(@CurrentUser() user: AuthUser) {
    return this.service.listLeaveTypeConfigs(user);
  }

  @Post('leave-types')
  @RequirePermissions('leave:write')
  createLeaveType(@CurrentUser() user: AuthUser, @Body() dto: SaveLeaveTypeConfigDto, @ReqMeta() meta: RequestMeta) {
    return this.service.createLeaveTypeConfig(dto, user, meta);
  }

  @Patch('leave-types/:id')
  @RequirePermissions('leave:write')
  updateLeaveType(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLeaveTypeConfigDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.updateLeaveTypeConfig(id, dto, user, meta);
  }

  @Post('leave-balances/provision')
  @HttpCode(200)
  @RequirePermissions('leave:write')
  provisionBalances(@CurrentUser() user: AuthUser, @Body() dto: ProvisionYearBalancesDto, @ReqMeta() meta: RequestMeta) {
    return this.service.provisionYearBalances(dto, user, meta);
  }

  // ==================== Leave Requests & Approvals (B.6) ====================

  @Post('leave-requests')
  @RequirePermissions('leave:write')
  createLeaveRequest(@CurrentUser() user: AuthUser, @Body() dto: CreateLeaveRequestDto, @ReqMeta() meta: RequestMeta) {
    return this.service.createLeaveRequest(user, dto, meta);
  }

  @Get('leave-requests')
  listLeaveRequests(@CurrentUser() user: AuthUser, @Query() query: ListLeaveRequestsDto) {
    return this.service.listLeaveRequests(query, user);
  }

  @Get('leave-requests/delegated')
  listDelegatedLeaves(@CurrentUser() user: AuthUser) {
    return this.service.listDelegatedPendingLeaves(user);
  }

  @Get('leave-requests/export')
  async exportLeaveRequests(@CurrentUser() user: AuthUser, @Query() filter: ReportFilterDto, @ReqMeta() meta: RequestMeta) {
    const { buf, type, filename } = await this.service.exportReport(user, { ...filter, report: 'leave_history' }, meta);
    return new StreamableFile(buf, { type, disposition: `attachment; filename="${filename}"` });
  }

  @Get('team-calendar')
  teamCalendar(@CurrentUser() user: AuthUser, @Query('month') month?: string, @Query('departmentId') departmentId?: string) {
    return this.service.getTeamLeaveCalendar(user, month, departmentId);
  }

  @Get('leave-requests/:id')
  getLeaveRequest(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getLeaveRequest(id, user);
  }

  @Patch('leave-requests/:id')
  updateLeaveRequest(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLeaveRequestDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.updateLeaveRequest(user, id, dto, meta);
  }

  @Patch('leave-requests/:id/decision')
  approveRejectLeave(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveRejectLeaveDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.approveRejectLeave(user, id, dto, meta);
  }

  @Patch('leave-requests/:id/cancel')
  cancelLeave(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ReqMeta() meta: RequestMeta) {
    return this.service.cancelLeave(user, id, meta);
  }

  // ==================== Delegations ====================

  @Get('delegations')
  @RequirePermissions('leave:read')
  listDelegations(@CurrentUser() user: AuthUser) {
    return this.service.listDelegations(user);
  }

  @Get('delegate-candidates')
  @RequirePermissions('leave:approve')
  listDelegateCandidates(@CurrentUser() user: AuthUser) {
    return this.service.listDelegateCandidates(user);
  }

  @Post('delegations')
  @RequirePermissions('leave:approve')
  createDelegation(@CurrentUser() user: AuthUser, @Body() dto: CreateDelegationDto, @ReqMeta() meta: RequestMeta) {
    return this.service.createDelegation(user, dto, meta);
  }

  @Delete('delegations/:id')
  @HttpCode(204)
  async deactivateDelegation(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ReqMeta() meta: RequestMeta) {
    await this.service.deactivateDelegation(user, id, meta);
  }

  // ==================== Leave Balances ====================

  @Get('leave-balances/:employeeId')
  @RequirePermissions('leave:read')
  getBalances(@CurrentUser() user: AuthUser, @Param('employeeId', ParseUUIDPipe) employeeId: string, @Query('year') year?: string) {
    return this.service.getBalances(employeeId, year ? parseInt(year, 10) : undefined, user);
  }

  @Post('leave-balances/bulk')
  @RequirePermissions('leave:write')
  upsertBalances(@CurrentUser() user: AuthUser, @Body() dto: BulkLeaveBalanceDto, @ReqMeta() meta: RequestMeta) {
    return this.service.upsertBalances(user, dto, meta);
  }

  @Patch('leave-balances/:id')
  @RequirePermissions('leave:write')
  updateBalance(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLeaveBalanceDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.updateBalance(user, id, dto, meta);
  }

  // ==================== Attendance (B.1) ====================

  @Post('attendance')
  @RequirePermissions('attendance:write')
  createAttendance(@CurrentUser() user: AuthUser, @Body() dto: CreateAttendanceRecordDto, @ReqMeta() meta: RequestMeta) {
    return this.service.createAttendance(user, dto, meta);
  }

  @Post('attendance/bulk')
  @RequirePermissions('attendance:write')
  bulkCreateAttendance(@CurrentUser() user: AuthUser, @Body() dto: BulkAttendanceDto, @ReqMeta() meta: RequestMeta) {
    return this.service.bulkCreateAttendance(user, dto, meta);
  }

  @Post('attendance/biometric-import')
  @HttpCode(200)
  @RequirePermissions('attendance:write')
  biometricImport(@CurrentUser() user: AuthUser, @Body() dto: BiometricImportDto, @ReqMeta() meta: RequestMeta) {
    return this.service.biometricImport(user, dto, meta);
  }

  @Post('attendance/recalculate')
  @HttpCode(200)
  @RequirePermissions('attendance:write')
  @ApiOperation({ summary: 'Recalculate existing attendance statuses against current shift, holiday, and overtime rules' })
  recalculateAttendance(@CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.service.recalculateAllAttendance(user, meta);
  }

  @Get('attendance')
  @RequirePermissions('attendance:read')
  listAttendance(@CurrentUser() user: AuthUser, @Query() query: ListAttendanceRecordsDto) {
    return this.service.listAttendance(query, user);
  }

  @Get('attendance/summary')
  @RequirePermissions('attendance:read')
  getAttendanceSummary(@CurrentUser() user: AuthUser, @Query() query: AttendanceSummaryDto) {
    return this.service.getAttendanceSummary(query, user);
  }

  @Get('attendance/export')
  async exportAttendance(@CurrentUser() user: AuthUser, @Query() filter: ReportFilterDto, @ReqMeta() meta: RequestMeta) {
    const { buf, type, filename } = await this.service.exportReport(user, { ...filter, report: filter.report ?? 'daily' }, meta);
    return new StreamableFile(buf, { type, disposition: `attachment; filename="${filename}"` });
  }

  @Get('attendance/:id')
  @RequirePermissions('attendance:read')
  getAttendance(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getAttendance(id, user);
  }

  @Patch('attendance/:id')
  @RequirePermissions('attendance:write')
  updateAttendance(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAttendanceRecordDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.updateAttendance(user, id, dto, meta);
  }

  @Delete('attendance/:id')
  @HttpCode(204)
  @RequirePermissions('attendance:write')
  async deleteAttendance(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ReqMeta() meta: RequestMeta) {
    await this.service.deleteAttendance(user, id, meta);
  }

  // ==================== Corrections & Exemptions (ATT-03 / LAT-03) ====================

  @Get('corrections')
  @RequirePermissions('attendance:read')
  listCorrections(@CurrentUser() user: AuthUser) {
    return this.service.listCorrections(user);
  }

  @Post('corrections')
  @RequirePermissions('attendance:read')
  createCorrection(@CurrentUser() user: AuthUser, @Body() dto: CreateCorrectionDto, @ReqMeta() meta: RequestMeta) {
    return this.service.createCorrection(user, dto, meta);
  }

  @Patch('corrections/:id/decision')
  @RequirePermissions('attendance:approve')
  reviewCorrection(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewDecisionDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.reviewCorrection(user, id, dto, meta);
  }

  // ==================== Shifts & Swaps (B.2) ====================

  @Get('shifts')
  @RequirePermissions('attendance:read')
  listShifts() {
    return this.service.listShifts();
  }

  @Post('shifts')
  @RequirePermissions('attendance:write')
  createShift(@CurrentUser() user: AuthUser, @Body() dto: SaveShiftDto, @ReqMeta() meta: RequestMeta) {
    return this.service.createShift(user, dto, meta);
  }

  @Patch('shifts/:id')
  @RequirePermissions('attendance:write')
  updateShift(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateShiftDto, @ReqMeta() meta: RequestMeta) {
    return this.service.updateShift(user, id, dto, meta);
  }

  @Get('shift-assignments')
  @RequirePermissions('attendance:read')
  listShiftAssignments(@CurrentUser() user: AuthUser, @Query('employeeId') employeeId?: string, @Query('departmentId') departmentId?: string) {
    return this.service.listShiftAssignments(user, { employeeId, departmentId });
  }

  @Post('shift-assignments/bulk')
  @HttpCode(200)
  @RequirePermissions('attendance:write')
  bulkAssignShift(@CurrentUser() user: AuthUser, @Body() dto: BulkAssignShiftDto, @ReqMeta() meta: RequestMeta) {
    return this.service.bulkAssignShift(user, dto, meta);
  }

  @Get('shift-swaps')
  @RequirePermissions('attendance:read')
  listShiftSwaps(@CurrentUser() user: AuthUser) {
    return this.service.listShiftSwaps(user);
  }

  @Post('shift-swaps')
  @RequirePermissions('attendance:read')
  createShiftSwap(@CurrentUser() user: AuthUser, @Body() dto: CreateShiftSwapDto, @ReqMeta() meta: RequestMeta) {
    return this.service.createShiftSwap(user, dto, meta);
  }

  @Patch('shift-swaps/:id/decision')
  @RequirePermissions('attendance:approve')
  reviewShiftSwap(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewDecisionDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.reviewShiftSwap(user, id, dto, meta);
  }

  // ==================== Holidays (B.7) ====================

  @Get('holidays')
  @RequirePermissions('attendance:read')
  listHolidays(@Query('year') year?: string) {
    return this.service.listHolidays(year ? parseInt(year, 10) : undefined);
  }

  @Post('holidays')
  @RequirePermissions('attendance:write')
  createHoliday(@CurrentUser() user: AuthUser, @Body() dto: SaveHolidayDto, @ReqMeta() meta: RequestMeta) {
    return this.service.createHoliday(user, dto, meta);
  }

  @Patch('holidays/:id')
  @RequirePermissions('attendance:write')
  updateHoliday(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateHolidayDto, @ReqMeta() meta: RequestMeta) {
    return this.service.updateHoliday(user, id, dto, meta);
  }

  @Delete('holidays/:id')
  @HttpCode(204)
  @RequirePermissions('attendance:write')
  async deleteHoliday(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ReqMeta() meta: RequestMeta) {
    await this.service.deleteHoliday(user, id, meta);
  }

  // ==================== Overtime Rules & Requests (B.4) ====================

  @Get('overtime-rules')
  @RequirePermissions('attendance:read')
  listOvertimeRules() {
    return this.service.listOvertimeRules();
  }

  @Post('overtime-rules')
  @RequirePermissions('attendance:write')
  createOvertimeRule(@CurrentUser() user: AuthUser, @Body() dto: SaveOvertimeRuleDto, @ReqMeta() meta: RequestMeta) {
    return this.service.createOvertimeRule(user, dto, meta);
  }

  @Patch('overtime-rules/:id')
  @RequirePermissions('attendance:write')
  updateOvertimeRule(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOvertimeRuleDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.updateOvertimeRule(user, id, dto, meta);
  }

  @Get('overtime-requests')
  @RequirePermissions('attendance:read')
  listOvertimeRequests(@CurrentUser() user: AuthUser, @Query('month') month?: string) {
    return this.service.listOvertimeRequests(user, month);
  }

  @Post('overtime-requests')
  @RequirePermissions('attendance:read')
  createOvertimeRequest(@CurrentUser() user: AuthUser, @Body() dto: CreateOvertimeRequestDto, @ReqMeta() meta: RequestMeta) {
    return this.service.createOvertimeRequest(user, dto, meta);
  }

  @Patch('overtime-requests/:id/decision')
  @RequirePermissions('attendance:approve')
  reviewOvertimeRequest(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewDecisionDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.reviewOvertimeRequest(user, id, dto, meta);
  }

  // ==================== Dashboard & Reports (B.8) ====================

  @Get('dashboard')
  @RequirePermissions('leave:read')
  dashboard(@CurrentUser() user: AuthUser, @Query('month') month?: string) {
    return this.service.getDashboard(user, month);
  }

  @Get('reports')
  report(@CurrentUser() user: AuthUser, @Query() filter: ReportFilterDto) {
    return this.service.getReport(user, filter);
  }

  @Get('reports/export')
  async exportReport(@CurrentUser() user: AuthUser, @Query() filter: ReportFilterDto, @ReqMeta() meta: RequestMeta) {
    const { buf, type, filename } = await this.service.exportReport(user, filter, meta);
    return new StreamableFile(buf, { type, disposition: `attachment; filename="${filename}"` });
  }
}
