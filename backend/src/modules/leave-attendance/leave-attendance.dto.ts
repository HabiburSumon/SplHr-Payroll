import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { PaginationDto } from '../../common/dto/pagination.dto';
import {
  AccrualMethod,
  ApprovalStatus,
  AttendanceSource,
  AttendanceStatus,
  CorrectionKind,
  HolidayType,
  LeaveStatus,
  LeaveType,
} from '../../common/hr';

const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' || value === null ? undefined : value);
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

// ==================== Leave Requests ====================

export class CreateLeaveRequestDto {
  @ApiProperty() @IsUUID() employeeId: string;
  @ApiProperty({ enum: LeaveType }) @IsEnum(LeaveType) type: LeaveType;
  @ApiProperty({ description: 'YYYY-MM-DD' }) @IsDateString() fromDate: string;
  @ApiProperty({ description: 'YYYY-MM-DD' }) @IsDateString() toDate: string;
  @ApiPropertyOptional({ minimum: 0.5, maximum: 365 }) @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.5) @Max(365) days?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isHalfDay?: boolean;
  @ApiPropertyOptional({ enum: ['first_half', 'second_half'] }) @IsOptional() @Transform(emptyToUndefined) @IsIn(['first_half', 'second_half']) halfDayPeriod?: 'first_half' | 'second_half';
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 500) attachmentUrl?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 2000) reason?: string;
}

export class CreateMyLeaveRequestDto {
  @ApiProperty({ enum: LeaveType }) @IsEnum(LeaveType) type: LeaveType;
  @ApiProperty({ description: 'YYYY-MM-DD' }) @IsDateString() fromDate: string;
  @ApiProperty({ description: 'YYYY-MM-DD' }) @IsDateString() toDate: string;
  @ApiPropertyOptional({ minimum: 0.5, maximum: 365 }) @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.5) @Max(365) days?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isHalfDay?: boolean;
  @ApiPropertyOptional({ enum: ['first_half', 'second_half'] }) @IsOptional() @Transform(emptyToUndefined) @IsIn(['first_half', 'second_half']) halfDayPeriod?: 'first_half' | 'second_half';
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 500) attachmentUrl?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 2000) reason?: string;
}

export class UpdateLeaveRequestDto extends PartialType(CreateLeaveRequestDto) {}

export class ApproveRejectLeaveDto {
  @ApiProperty({ enum: [LeaveStatus.APPROVED, LeaveStatus.REJECTED] }) @IsIn([LeaveStatus.APPROVED, LeaveStatus.REJECTED]) status: LeaveStatus.APPROVED | LeaveStatus.REJECTED;
  @ApiPropertyOptional({ minimum: 0.5, maximum: 365 }) @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.5) @Max(365) approvedDays?: number;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Transform(emptyToUndefined) @IsDateString() approvedFromDate?: string;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Transform(emptyToUndefined) @IsDateString() approvedToDate?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 2000) approvalNote?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 2000) rejectionReason?: string;
}

export class ListLeaveRequestsDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @Length(1, 100) search?: string;
  @ApiPropertyOptional({ enum: LeaveType }) @IsOptional() @Transform(emptyToUndefined) @IsEnum(LeaveType) type?: LeaveType;
  @ApiPropertyOptional({ enum: LeaveStatus }) @IsOptional() @Transform(emptyToUndefined) @IsEnum(LeaveStatus) status?: LeaveStatus;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() employeeId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() designationId?: string;
  @ApiPropertyOptional({ description: 'YYYY-MM' }) @IsOptional() @Transform(emptyToUndefined) @Length(7, 7) month?: string;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Transform(emptyToUndefined) @IsDateString() fromDate?: string;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Transform(emptyToUndefined) @IsDateString() toDate?: string;
}

// ==================== Leave Balances & Type Configs ====================

export class CreateLeaveBalanceDto {
  @ApiProperty() @IsUUID() employeeId: string;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(2000) @Max(2100) year: number;
  @ApiProperty({ enum: LeaveType }) @IsEnum(LeaveType) type: LeaveType;
  @ApiProperty({ minimum: 0 }) @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) entitled: number;
  @ApiPropertyOptional({ minimum: 0 }) @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) carriedForward?: number;
}

export class UpdateLeaveBalanceDto {
  @ApiPropertyOptional({ minimum: 0 }) @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) entitled?: number;
  @ApiPropertyOptional({ minimum: 0 }) @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) carriedForward?: number;
}

export class BulkLeaveBalanceDto {
  @ApiProperty({ type: [CreateLeaveBalanceDto] }) @IsArray() @ArrayMaxSize(500) @Type(() => CreateLeaveBalanceDto) balances: CreateLeaveBalanceDto[];
}

export class SaveLeaveTypeConfigDto {
  @ApiProperty({ enum: LeaveType }) @IsEnum(LeaveType) type: LeaveType;
  @ApiProperty() @IsString() @Length(2, 120) name: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPaid?: boolean;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(365) yearlyEntitlement?: number;
  @ApiPropertyOptional({ enum: AccrualMethod }) @IsOptional() @IsEnum(AccrualMethod) accrualMethod?: AccrualMethod;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(365) carryForwardLimit?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() encashable?: boolean;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(365) encashmentLimit?: number;
  @ApiPropertyOptional({ enum: ['all', 'female', 'male'] }) @IsOptional() @IsIn(['all', 'female', 'male']) eligibleGender?: 'all' | 'female' | 'male';
  @ApiPropertyOptional() @IsOptional() @IsArray() eligibleEmploymentTypes?: string[];
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(120) minServiceMonths?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() allowNegativeBalance?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() requiresAttachment?: boolean;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 120) employeeGroup?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 20) employmentType?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateLeaveTypeConfigDto extends PartialType(SaveLeaveTypeConfigDto) {}

export class ProvisionYearBalancesDto {
  @ApiProperty() @Type(() => Number) @IsInt() @Min(2000) @Max(2100) year: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() carryForwardFromPrevious?: boolean;
}

// ==================== Attendance ====================

export class WebCheckDto {
  @ApiProperty({ description: 'GPS latitude (-90 to 90)' })
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude: number;

  @ApiProperty({ description: 'GPS longitude (-180 to 180)' })
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude: number;

  @ApiPropertyOptional({ description: 'GPS accuracy in meters' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  accuracy?: number;

  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 255) location?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 500) remarks?: string;
}

export class CreateAttendanceRecordDto {
  @ApiProperty() @IsUUID() employeeId: string;
  @ApiProperty({ description: 'YYYY-MM-DD' }) @IsDateString() date: string;
  @ApiProperty({ enum: AttendanceStatus }) @IsEnum(AttendanceStatus) status: AttendanceStatus;
  @ApiPropertyOptional({ enum: AttendanceSource }) @IsOptional() @IsEnum(AttendanceSource) source?: AttendanceSource;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @Matches(TIME_RE, { message: 'checkIn must be HH:MM or HH:MM:SS' }) checkIn?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @Matches(TIME_RE, { message: 'checkOut must be HH:MM or HH:MM:SS' }) checkOut?: string;
  @ApiPropertyOptional({ minimum: 0, maximum: 24 }) @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(24) workHours?: number;
  @ApiPropertyOptional({ minimum: 0, maximum: 24 }) @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(24) overtimeHours?: number;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() shiftId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() leaveRequestId?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isExempt?: boolean;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 100) exemptionReason?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(0, 1000) remarks?: string;
}

export class UpdateAttendanceRecordDto extends PartialType(CreateAttendanceRecordDto) {}

export class BulkAttendanceDto {
  @ApiProperty({ type: [CreateAttendanceRecordDto] }) @IsArray() @ArrayMaxSize(1000) @Type(() => CreateAttendanceRecordDto) records: CreateAttendanceRecordDto[];
}

export class BiometricPunchDto {
  @ApiProperty() @IsString() employeeNo: string;
  @ApiProperty({ description: 'YYYY-MM-DD' }) @IsDateString() date: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @Matches(TIME_RE) checkIn?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @Matches(TIME_RE) checkOut?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 100) deviceId?: string;
}

export class BiometricImportDto {
  @ApiProperty({ type: [BiometricPunchDto] }) @IsArray() @ArrayMaxSize(2000) @Type(() => BiometricPunchDto) punches: BiometricPunchDto[];
}

export class ListAttendanceRecordsDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @Length(1, 100) search?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() employeeId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() designationId?: string;
  @ApiPropertyOptional({ enum: AttendanceStatus }) @IsOptional() @Transform(emptyToUndefined) @IsEnum(AttendanceStatus) status?: AttendanceStatus;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Transform(emptyToUndefined) @IsDateString() date?: string;
  @ApiPropertyOptional({ description: 'YYYY-MM' }) @IsOptional() @Transform(emptyToUndefined) @Length(7, 7) month?: string;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Transform(emptyToUndefined) @IsDateString() fromDate?: string;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Transform(emptyToUndefined) @IsDateString() toDate?: string;
}

export class AttendanceSummaryDto extends PaginationDto {
  @ApiPropertyOptional({ description: 'YYYY-MM' }) @IsOptional() @Transform(emptyToUndefined) @Length(7, 7) month?: string;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Transform(emptyToUndefined) @IsDateString() fromDate?: string;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Transform(emptyToUndefined) @IsDateString() toDate?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() designationId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() employeeId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @Length(1, 100) search?: string;
}

// ==================== Corrections & Exemptions ====================

export class CreateCorrectionDto {
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() employeeId?: string;
  @ApiProperty({ description: 'YYYY-MM-DD' }) @IsDateString() date: string;
  @ApiProperty({ enum: CorrectionKind }) @IsEnum(CorrectionKind) kind: CorrectionKind;
  @ApiPropertyOptional({ enum: AttendanceStatus }) @IsOptional() @IsEnum(AttendanceStatus) requestedStatus?: AttendanceStatus;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @Matches(TIME_RE) requestedCheckIn?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @Matches(TIME_RE) requestedCheckOut?: string;
  @ApiProperty() @IsString() @Length(3, 2000) reason: string;
}

export class ReviewDecisionDto {
  @ApiProperty({ enum: [ApprovalStatus.APPROVED, ApprovalStatus.REJECTED] }) @IsIn([ApprovalStatus.APPROVED, ApprovalStatus.REJECTED]) status: ApprovalStatus.APPROVED | ApprovalStatus.REJECTED;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 1000) reviewNote?: string;
}

// ==================== Shifts ====================

export class SaveShiftDto {
  @ApiProperty() @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value)) @IsString() @Length(2, 30) code: string;
  @ApiProperty() @IsString() @Length(2, 120) name: string;
  @ApiProperty() @Matches(TIME_RE, { message: 'startTime must be HH:MM' }) startTime: string;
  @ApiProperty() @Matches(TIME_RE, { message: 'endTime must be HH:MM' }) endTime: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(180) graceMinutes?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(240) breakMinutes?: number;
  @ApiPropertyOptional() @IsOptional() @IsArray() weeklyOffDays?: number[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isNightShift?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isRotating?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateShiftDto extends PartialType(SaveShiftDto) {}

export class BulkAssignShiftDto {
  @ApiProperty() @IsUUID() shiftId: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsUUID('4', { each: true }) employeeIds?: string[];
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() departmentId?: string;
  @ApiProperty({ description: 'YYYY-MM-DD' }) @IsDateString() effectiveFrom: string;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Transform(emptyToUndefined) @IsDateString() effectiveTo?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 500) remarks?: string;
}

export class CreateShiftSwapDto {
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() targetEmployeeId?: string;
  @ApiProperty() @IsUUID() requestedShiftId: string;
  @ApiProperty({ description: 'YYYY-MM-DD' }) @IsDateString() swapDate: string;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Transform(emptyToUndefined) @IsDateString() endDate?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 1000) reason?: string;
}

// ==================== Holidays ====================

export class SaveHolidayDto {
  @ApiProperty() @IsString() @Length(2, 150) name: string;
  @ApiProperty({ description: 'YYYY-MM-DD' }) @IsDateString() date: string;
  @ApiPropertyOptional({ enum: HolidayType }) @IsOptional() @IsEnum(HolidayType) type?: HolidayType;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 150) location?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isWorkingHoliday?: boolean;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 1000) description?: string;
}

export class UpdateHolidayDto extends PartialType(SaveHolidayDto) {}

// ==================== Overtime Rules & Requests ====================

export class SaveOvertimeRuleDto {
  @ApiProperty() @IsString() @Length(2, 120) name: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 20) employmentType?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(10) weekdayRate?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(10) weekendRate?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(10) holidayRate?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.5) @Max(24) dailyLimitHours?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(168) weeklyLimitHours?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(400) monthlyLimitHours?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(31) lateThresholdCount?: number;
  @ApiPropertyOptional({ enum: ['none', 'leave', 'salary'] }) @IsOptional() @IsIn(['none', 'leave', 'salary']) lateDeductionType?: 'none' | 'leave' | 'salary';
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10) lateDeductionDays?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() autoCalculate?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateOvertimeRuleDto extends PartialType(SaveOvertimeRuleDto) {}

export class CreateOvertimeRequestDto {
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() employeeId?: string;
  @ApiProperty({ description: 'YYYY-MM-DD' }) @IsDateString() date: string;
  @ApiProperty() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.5) @Max(24) hours: number;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsString() @Length(1, 1000) reason?: string;
}

// ==================== Delegations & Reports ====================

export class CreateDelegationDto {
  @ApiProperty() @IsUUID() delegateUserId: string;
  @ApiProperty({ description: 'YYYY-MM-DD' }) @IsDateString() fromDate: string;
  @ApiProperty({ description: 'YYYY-MM-DD' }) @IsDateString() toDate: string;
}

export class ReportFilterDto {
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsIn(['daily', 'monthly', 'late_early', 'absent', 'leave_balance', 'leave_history', 'overtime', 'shift_roster']) report?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsIn(['xlsx', 'pdf']) format?: 'xlsx' | 'pdf';
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsDateString() date?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @Length(7, 7) month?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsDateString() fromDate?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsDateString() toDate?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() designationId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() employeeId?: string;
}
