import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsISO8601, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { PaginationDto } from '../../common/dto/pagination.dto';
import { ExitCategory, LeavingReason, SeparationStatus } from '../../common/hr';

const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' ? undefined : value);

export class CreateSeparationDto {
  @ApiProperty() @IsUUID() employeeId: string;
  @ApiProperty() @IsISO8601({ strict: true }) resignationDate: string;
  @ApiProperty() @IsISO8601({ strict: true }) lastWorkingDate: string;
  @ApiProperty({ enum: LeavingReason }) @IsEnum(LeavingReason) reasonForLeaving: LeavingReason;
  @ApiProperty({ enum: ExitCategory }) @IsEnum(ExitCategory) exitCategory: ExitCategory;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() replacementRequired?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() criticalPosition?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() exitInterviewCompleted?: boolean;
  @ApiPropertyOptional({ enum: ['accepted', 'completed'], description: 'Use completed to record someone who has already left' })
  @IsOptional()
  @IsEnum(SeparationStatus)
  status?: SeparationStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 2000) remarks?: string;
}

export class UpdateSeparationDto {
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) resignationDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) lastWorkingDate?: string;
  @ApiPropertyOptional({ enum: LeavingReason }) @IsOptional() @IsEnum(LeavingReason) reasonForLeaving?: LeavingReason;
  @ApiPropertyOptional({ enum: ExitCategory }) @IsOptional() @IsEnum(ExitCategory) exitCategory?: ExitCategory;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() replacementRequired?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() criticalPosition?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() exitInterviewCompleted?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 2000) remarks?: string;
}

/** An employee resigning for themselves. */
export class SubmitResignationDto {
  @ApiPropertyOptional({ description: 'Defaults to today + the notice period' }) @IsOptional() @IsISO8601({ strict: true }) lastWorkingDate?: string;
  @ApiProperty({ enum: LeavingReason }) @IsEnum(LeavingReason) reasonForLeaving: LeavingReason;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 2000) remarks?: string;
}

export class AcceptDto {
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) lastWorkingDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 2000) remarks?: string;
}
export class RejectDto {
  @ApiProperty() @IsString() @Length(3, 2000) reason: string;
}

export class ListSeparationsDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @Length(1, 100) search?: string;
  @ApiPropertyOptional({ enum: SeparationStatus }) @IsOptional() @Transform(emptyToUndefined) @IsEnum(SeparationStatus) status?: SeparationStatus;
  @ApiPropertyOptional({ enum: ExitCategory }) @IsOptional() @Transform(emptyToUndefined) @IsEnum(ExitCategory) exitCategory?: ExitCategory;
  @ApiPropertyOptional({ description: 'YYYY-MM of the resignation date' }) @IsOptional() @Transform(emptyToUndefined) @Length(7, 7) month?: string;
}
