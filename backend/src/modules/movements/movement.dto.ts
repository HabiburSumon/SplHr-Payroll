import { PartialType } from '@nestjs/swagger';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationDto } from '../../common/dto/pagination.dto';

const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' || value === null ? undefined : value);

export class SaveTransportRuleDto {
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(2, 120)
  tierName: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  designationKeywords: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  designationId?: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(15)
  @IsString({ each: true })
  allowedModes: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  priority?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateTransportRuleDto extends PartialType(SaveTransportRuleDto) {}

export class MovementEntryInputDto {
  @ApiProperty({ description: 'YYYY-MM-DD' })
  @IsDateString()
  entryDate: string;

  @ApiProperty({ example: 'H/O' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 200)
  fromLocation: string;

  @ApiProperty({ example: 'IUB, DOHS Mohakhali' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 200)
  toLocation: string;

  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(2, 500)
  purpose: string;

  @ApiProperty({ type: [String], example: ['Bus', 'Rickshaw'] })
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  transportModes: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  officeVehicleUsed?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isFixedConveyance?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @Length(1, 500)
  deviationNote?: string;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(500000)
  amount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @Length(1, 500)
  attachmentUrl?: string;
}

export class CreateMovementLogDto {
  @ApiPropertyOptional({ description: 'Optional for admins; defaults to current user employeeId' })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  employeeId?: string;

  @ApiProperty({ description: 'YYYY-MM-DD' })
  @IsDateString()
  logDate: string;

  @ApiProperty({ example: 'Head Office' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 150)
  projectName: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @Length(1, 1000)
  notes?: string;

  @ApiProperty({ type: [MovementEntryInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => MovementEntryInputDto)
  entries: MovementEntryInputDto[];
}

export class UpdateMovementLogDto extends PartialType(CreateMovementLogDto) {}

export class ListMovementsDto extends PaginationDto {
  @ApiPropertyOptional({ description: 'YYYY-MM' })
  @IsOptional()
  @Transform(emptyToUndefined)
  @Length(7, 7)
  month?: string;

  @ApiPropertyOptional({ description: 'YYYY' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2020)
  @Max(2050)
  year?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  employeeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() ? value.trim() : undefined))
  @IsString()
  @Length(1, 150)
  projectName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() ? value.trim() : undefined))
  @IsString()
  @Length(1, 100)
  search?: string;
}

export class ExportMovementPayrollDto {
  @ApiPropertyOptional({ description: 'YYYY-MM' })
  @IsOptional()
  @Transform(emptyToUndefined)
  @Length(7, 7)
  month?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  employeeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() ? value.trim() : undefined))
  @IsString()
  @Length(1, 150)
  projectName?: string;

  @ApiPropertyOptional({ enum: ['xlsx', 'csv'] })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(['xlsx', 'csv'])
  format?: 'xlsx' | 'csv';
}

export class ExportMovementBillDto {
  @ApiPropertyOptional({ description: 'YYYY-MM' })
  @IsOptional()
  @Transform(emptyToUndefined)
  @Length(7, 7)
  month?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  employeeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() ? value.trim() : undefined))
  @IsString()
  @Length(1, 150)
  projectName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  logId?: string;
}
