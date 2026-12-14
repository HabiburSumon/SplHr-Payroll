import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsEnum, IsInt, IsISO8601, IsIn, IsObject, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { PaginationDto } from '../../common/dto/pagination.dto';
import { ProbationDecision } from '../../common/hr';

const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' ? undefined : value);

export class EvaluationDto {
  @ApiProperty({ example: { jobKnowledge: { rating: 4, comment: 'Strong' } }, description: 'All eight areas, each rated 1 to 5' })
  @IsObject()
  ratings: Record<string, { rating: number; comment?: string }>;
  @ApiProperty({ enum: ProbationDecision }) @IsEnum(ProbationDecision) recommendation: ProbationDecision;
}

export class DecisionDto {
  @ApiProperty({ enum: ProbationDecision }) @IsEnum(ProbationDecision) decision: ProbationDecision;
  @ApiPropertyOptional({ description: 'Effective date, defaults to today' }) @IsOptional() @IsISO8601({ strict: true }) date?: string;
  @ApiPropertyOptional({ description: 'Extend only: 1 to 12 months' }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(12) extensionMonths?: number;
  @ApiPropertyOptional({ description: 'Extend: reason for extension (required)' }) @IsOptional() @IsString() @Length(3, 1000) reason?: string;
  @ApiPropertyOptional({ description: 'Terminate only: defaults to the decision date' }) @IsOptional() @IsISO8601({ strict: true }) lastWorkingDate?: string;
  @ApiPropertyOptional({ description: 'Needed to decide without a manager evaluation on file' }) @IsOptional() @IsString() @Length(5, 1000) overrideReason?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 2000) remarks?: string;
}

export class UpdateProbationDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 24 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(24) probationMonths?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(0, 2000) remarks?: string;
}

export class ListProbationDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @Length(1, 100) search?: string;
  @ApiPropertyOptional({ enum: ['under_probation', 'evaluation_pending', 'confirmed', 'extended', 'terminated', 'resigned'] })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(['under_probation', 'evaluation_pending', 'confirmed', 'extended', 'terminated', 'resigned'])
  status?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndefined) @IsUUID() businessId?: string;
  @ApiPropertyOptional({ description: 'YYYY-MM: probation ends in that month' }) @IsOptional() @Transform(emptyToUndefined) @Length(7, 7) dueMonth?: string;
}
