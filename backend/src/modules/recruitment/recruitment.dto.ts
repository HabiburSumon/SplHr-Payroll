import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { PaginationDto } from '../../common/dto/pagination.dto';
import { DelayReason, OfferDecision, RecruitmentSource, RequisitionStatus } from '../../common/hr';

const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' ? undefined : value);
const toBool = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : undefined);

export class CreateRequisitionDto {
  @ApiProperty({ example: '2026-05-05' }) @IsISO8601({ strict: true }) requisitionDate: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() businessId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() unitId?: string;
  @ApiProperty() @IsUUID() departmentId: string;
  @ApiProperty() @IsString() @Length(2, 150) position: string;
  @ApiPropertyOptional({ example: 'Mid-Level' }) @IsOptional() @IsString() @Length(1, 50) gradeLevel?: string;
  @ApiProperty({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1) @Max(500) vacancyQty: number;
  @ApiProperty() @IsString() @Length(2, 150) requestedBy: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 150) recruitmentOwner?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() critical?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) jobCircularDate?: string;
  @ApiPropertyOptional({ enum: RecruitmentSource }) @IsOptional() @IsEnum(RecruitmentSource) source?: RecruitmentSource;
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) cvShortlistedDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) firstInterviewDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) secondInterviewDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) offerDate?: string;
  @ApiPropertyOptional({ enum: OfferDecision }) @IsOptional() @IsEnum(OfferDecision) offerDecision?: OfferDecision;
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) joiningDate?: string;
  @ApiPropertyOptional({ enum: RequisitionStatus }) @IsOptional() @IsEnum(RequisitionStatus) status?: RequisitionStatus;
  @ApiPropertyOptional({ enum: DelayReason }) @IsOptional() @IsEnum(DelayReason) delayReason?: DelayReason;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 2000) remarks?: string;
}

/** On update, null clears an optional field. */
export class UpdateRequisitionDto extends PartialType(CreateRequisitionDto) {}

export class ListRequisitionsDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @Length(1, 100) search?: string;
  @ApiPropertyOptional({ enum: RequisitionStatus }) @IsOptional() @Transform(emptyToUndefined) @IsEnum(RequisitionStatus) status?: RequisitionStatus;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() businessId?: string;
  @ApiPropertyOptional({ enum: RecruitmentSource }) @IsOptional() @Transform(emptyToUndefined) @IsEnum(RecruitmentSource) source?: RecruitmentSource;
  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() critical?: boolean;
  @ApiPropertyOptional({ description: 'YYYY-MM: requisitions raised in that month' }) @IsOptional() @Transform(emptyToUndefined) @Length(7, 7) month?: string;
}

export class MonthQueryDto {
  @ApiPropertyOptional({ description: 'YYYY-MM, defaults to the current month' }) @IsOptional() @Transform(emptyToUndefined) @Length(7, 7) month?: string;
}
