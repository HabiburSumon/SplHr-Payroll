import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsInt,
  IsIn,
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

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' || value === null ? undefined : value);

export class DailyLabourItemInputDto {
  @ApiProperty({ example: 'Daily Market Helper' })
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  labourType: string;

  @ApiProperty({ example: 3 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  count: number;

  @ApiPropertyOptional({ example: 'Nos.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 20)
  unit?: string;

  @ApiPropertyOptional({ example: 1500 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100_000_000)
  amount?: number;
}

export class CreateDailyLabourDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  departmentId?: string;

  @ApiProperty({ example: 'Smart Matin Castle' })
  @Transform(trim)
  @IsString()
  @Length(1, 200)
  projectName: string;

  @ApiPropertyOptional({ example: 'Bashundhara Project. (1208)Plot.(I)Block.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 300)
  locationAddress?: string;

  @ApiProperty({ example: '2026-12-23' })
  @IsDateString()
  reportDate: string;

  @ApiPropertyOptional({ example: 'Piling Mud House Brick wall Work Purpose.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 2000)
  note?: string;

  @ApiProperty({ type: [DailyLabourItemInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => DailyLabourItemInputDto)
  items: DailyLabourItemInputDto[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  imageUrls?: string[];
}

export class UpdateDailyLabourDto extends PartialType(CreateDailyLabourDto) {}

export class ListDailyLabourDto extends PaginationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @Length(1, 200)
  projectName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsDateString()
  fromDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsDateString()
  toDate?: string;

  @ApiPropertyOptional({ description: 'YYYY-MM' })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @Length(7, 7)
  month?: string;
}

export class ExportDailyLabourDto {
  @ApiPropertyOptional({ description: 'YYYY-MM' })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @Length(7, 7)
  month?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @Length(1, 200)
  projectName?: string;

  @ApiPropertyOptional({ enum: ['xlsx', 'pdf'] })
  @IsOptional()
  @IsIn(['xlsx', 'pdf'])
  format?: 'xlsx' | 'pdf';
}
