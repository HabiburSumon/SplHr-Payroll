import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayUnique, IsArray, IsEnum, IsOptional, IsString, Length, Matches } from 'class-validator';
import { DataScope } from '../../common/enums';

export class CreateRoleDto {
  @ApiProperty() @IsString() @Length(2, 80) name: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(0, 255) description?: string;
  @ApiProperty({ enum: DataScope }) @IsEnum(DataScope) dataScope: DataScope;
  @ApiProperty({ type: [String], example: ['employee:read'] })
  @IsArray()
  @ArrayUnique()
  @Matches(/^[a-z-]+:[a-z-]+$/, { each: true })
  permissions: string[];
}

export class UpdateRoleDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 80) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(0, 255) description?: string;
  @ApiPropertyOptional({ enum: DataScope }) @IsOptional() @IsEnum(DataScope) dataScope?: DataScope;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @Matches(/^[a-z-]+:[a-z-]+$/, { each: true })
  permissions?: string[];
}
