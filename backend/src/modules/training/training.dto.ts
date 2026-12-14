import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsInt, IsISO8601, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { PaginationDto } from '../../common/dto/pagination.dto';
import { Attendance, TrainingCategory, TrainingEvaluation, TrainingNature, TrainingSource, TrainingStatus } from '../../common/hr';

const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' ? undefined : value);

export class CreateSessionDto {
  @ApiProperty() @IsString() @Length(3, 200) topic: string;
  @ApiProperty({ enum: TrainingCategory }) @IsEnum(TrainingCategory) category: TrainingCategory;
  @ApiProperty() @IsISO8601({ strict: true }) trainingDate: string;
  @ApiProperty({ minimum: 0.25, maximum: 80 }) @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.25) @Max(80) durationHours: number;
  @ApiProperty() @IsString() @Length(2, 150) trainer: string;
  @ApiProperty({ enum: TrainingSource }) @IsEnum(TrainingSource) source: TrainingSource;
  @ApiProperty({ enum: TrainingNature }) @IsEnum(TrainingNature) nature: TrainingNature;
  @ApiPropertyOptional({ enum: TrainingStatus }) @IsOptional() @IsEnum(TrainingStatus) status?: TrainingStatus;
  @ApiPropertyOptional() @IsOptional() @IsUUID() businessId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 2000) businessImpact?: string;
  @ApiPropertyOptional({ description: 'Leave empty to decide automatically from score gain and feedback' }) @IsOptional() @IsBoolean() followUpRequired?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 2000) remarks?: string;
}
export class UpdateSessionDto extends PartialType(CreateSessionDto) {}

export class AddParticipantsDto {
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(1000) @IsUUID('all', { each: true }) employeeIds?: string[];
  @ApiPropertyOptional({ description: 'Enrol everyone active in this department' }) @IsOptional() @IsUUID() departmentId?: string;
  @ApiPropertyOptional({ description: 'Enrol everyone active in this business' }) @IsOptional() @IsUUID() businessId?: string;
}

export class UpdateParticipantDto {
  @ApiPropertyOptional({ enum: Attendance }) @IsOptional() @IsEnum(Attendance) attendance?: Attendance;
  @ApiPropertyOptional({ minimum: 0, maximum: 100 }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100) preScore?: number;
  @ApiPropertyOptional({ minimum: 0, maximum: 100 }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100) postScore?: number;
  @ApiPropertyOptional({ minimum: 0, maximum: 100 }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100) feedbackScore?: number;
  @ApiPropertyOptional({ enum: TrainingEvaluation }) @IsOptional() @IsEnum(TrainingEvaluation) evaluation?: TrainingEvaluation;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(0, 1000) remarks?: string;
}

export class ListSessionsDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @Length(1, 100) search?: string;
  @ApiPropertyOptional({ enum: TrainingCategory }) @IsOptional() @Transform(emptyToUndefined) @IsEnum(TrainingCategory) category?: TrainingCategory;
  @ApiPropertyOptional({ enum: TrainingStatus }) @IsOptional() @Transform(emptyToUndefined) @IsEnum(TrainingStatus) status?: TrainingStatus;
  @ApiPropertyOptional({ enum: TrainingNature }) @IsOptional() @Transform(emptyToUndefined) @IsEnum(TrainingNature) nature?: TrainingNature;
  @ApiPropertyOptional({ description: 'YYYY-MM' }) @IsOptional() @Transform(emptyToUndefined) @Length(7, 7) month?: string;
}

export class EmployeeSummaryDto extends PaginationDto {
  @ApiPropertyOptional({ description: 'YYYY-MM, defaults to the current month' }) @IsOptional() @Transform(emptyToUndefined) @Length(7, 7) month?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @Length(1, 100) search?: string;
  @ApiPropertyOptional({ enum: ['green', 'yellow', 'red'] }) @IsOptional() @Transform(emptyToUndefined) @IsEnum({ green: 'green', yellow: 'yellow', red: 'red' }) light?: 'green' | 'yellow' | 'red';
}
