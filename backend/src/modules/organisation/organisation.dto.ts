import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsObject, IsOptional, IsString, Length, Matches } from 'class-validator';

export class CreateBusinessDto {
  @ApiProperty({ example: 'STBL' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z0-9]{2,10}$/, { message: 'code must be 2-10 letters or digits (it becomes the employee ID prefix)' })
  code: string;
  @ApiProperty() @IsString() @Length(2, 150) name: string;
}
export class UpdateBusinessDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 150) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
export class CreateUnitDto {
  @ApiProperty() @IsString() @Length(2, 150) name: string;
}
export class UpdateUnitDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 150) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdateSettingsDto {
  @ApiProperty({ example: { 'training.annualHoursTarget': 24 } }) @IsObject() values: Record<string, number>;
}
