import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsISO8601,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { PaginationDto } from '../../common/dto/pagination.dto';
import { EmployeeStatus, EmploymentType, Gender, MaritalStatus } from '../../common/enums';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' ? undefined : value);

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
// Bangladesh NID: 10 (smart card), 13 (old) or 17 (old) digits.
export const NID_PATTERN = /^(\d{10}|\d{13}|\d{17})$/;
export const PHONE_PATTERN = /^\+?[0-9][0-9\s-]{6,19}$/;

export class CreateEmployeeDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 100) firstName: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(1, 100) lastName?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) dateOfBirth?: string;
  @ApiPropertyOptional({ enum: Gender }) @IsOptional() @IsEnum(Gender) gender?: Gender;
  @ApiPropertyOptional({ enum: BLOOD_GROUPS }) @IsOptional() @IsIn(BLOOD_GROUPS) bloodGroup?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(1, 50) religion?: string;
  @ApiPropertyOptional({ enum: MaritalStatus }) @IsOptional() @IsEnum(MaritalStatus) maritalStatus?: MaritalStatus;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(1, 150) spouseName?: string;
  @ApiPropertyOptional({ description: '10, 13 or 17 digits. Stored encrypted.' })
  @IsOptional()
  @Matches(NID_PATTERN, { message: 'nid must be 10, 13 or 17 digits' })
  nid?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value)) @IsEmail() personalEmail?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value)) @IsEmail() workEmail?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(PHONE_PATTERN, { message: 'phone number looks invalid' }) phone?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(PHONE_PATTERN, { message: 'secondary phone number looks invalid' }) secondaryPhone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 150) emergencyContactName?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(PHONE_PATTERN, { message: 'emergency contact phone looks invalid' }) emergencyContactPhone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 50) emergencyContactRelation?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 1000) presentAddress?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 1000) permanentAddress?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{9,14}$/, { message: 'tin must be 9 to 14 digits' }) tin?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 100) bankName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 100) bankBranch?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 150) bankAccountName?: string;
  @ApiPropertyOptional({ description: 'Stored encrypted.' })
  @IsOptional()
  @Matches(/^[0-9A-Za-z-]{6,34}$/, { message: 'bank account number looks invalid' })
  bankAccountNumber?: string;
  @ApiPropertyOptional({ description: '9-digit BEFTN routing branch code' })
  @IsOptional()
  @Matches(/^\d{9}$/, { message: 'routingBranchCode must be exactly 9 digits' })
  routingBranchCode?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() pfEnabled?: boolean;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @Min(0) @Max(100_000_000) defaultSalary?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @Min(0) @Max(100_000_000) defaultCashAmount?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @Min(0) @Max(100_000_000) defaultIncomeTax?: number;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(1, 150) projectLocation?: string;
  @ApiProperty({ enum: EmploymentType }) @IsEnum(EmploymentType) employmentType: EmploymentType;
  @ApiPropertyOptional({ enum: EmployeeStatus }) @IsOptional() @IsEnum(EmployeeStatus) status?: EmployeeStatus;
  @ApiProperty({ example: '2026-01-15' }) @IsISO8601({ strict: true }) joiningDate: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) probationEndDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) confirmationDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 150) workLocation?: string;
  @ApiPropertyOptional({ description: 'Business concern. Its code prefixes the employee number (SPL-001).' }) @IsOptional() @IsUUID() businessId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() unitId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() designationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() gradeId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() managerId?: string;
}

/** On update, null clears an optional value; omitted fields are untouched. */
export class UpdateEmployeeDto extends PartialType(CreateEmployeeDto) {}

export class ListEmployeesDto extends PaginationDto {
  @ApiPropertyOptional({ description: 'Matches name, employee no, work email, phone' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  search?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() businessId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() designationId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() managerId?: string;
  @ApiPropertyOptional({ enum: EmployeeStatus }) @IsOptional() @Transform(emptyToUndefined) @IsEnum(EmployeeStatus) status?: EmployeeStatus;
  @ApiPropertyOptional({ enum: EmploymentType }) @IsOptional() @Transform(emptyToUndefined) @IsEnum(EmploymentType) employmentType?: EmploymentType;
  @ApiPropertyOptional({ enum: ['employeeNo', 'name', 'joiningDate', 'department', 'status'] })
  @IsOptional()
  @IsIn(['employeeNo', 'name', 'joiningDate', 'department', 'status'])
  sortBy?: string;
  @ApiPropertyOptional({ enum: ['asc', 'desc'] }) @IsOptional() @IsIn(['asc', 'desc']) sortDir?: 'asc' | 'desc';
}

export class EducationDto {
  @ApiProperty() @IsString() @Length(1, 150) degree: string;
  @ApiProperty() @IsString() @Length(1, 200) institution: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 150) fieldOfStudy?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1950) @Max(2100) passingYear?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 50) result?: string;
}

export class CommitDocxImportDto {
  @IsOptional()
  @IsIn(['skip', 'update', 'create'])
  upsertPolicy?: 'skip' | 'update' | 'create';

  @IsOptional()
  @IsString()
  projectMappings?: string;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  applyTypoSuggestions?: boolean;

  @IsOptional()
  @IsEnum(EmploymentType)
  defaultEmploymentType?: EmploymentType;

  @IsOptional()
  @IsISO8601({ strict: true })
  defaultJoiningDate?: string;
}

export class ExperienceDto {
  @ApiProperty() @IsString() @Length(1, 200) company: string;
  @ApiProperty() @IsString() @Length(1, 150) title: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) fromDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) toDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 1000) notes?: string;
}
