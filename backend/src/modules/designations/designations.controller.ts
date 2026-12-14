import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsUUID } from 'class-validator';
import { CurrentUser, ReqMeta, RequirePermissions } from '../../common/decorators';
import { AuthUser, RequestMeta } from '../../common/types';
import { CreateDesignationDto, CreateGradeDto, UpdateDesignationDto, UpdateGradeDto } from './designations.dto';
import { DesignationsService } from './designations.service';

class ListDesignationsDto {
  @IsOptional() @IsUUID() departmentId?: string;
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeInactive?: boolean;
}

@ApiTags('designations')
@ApiBearerAuth()
@Controller()
export class DesignationsController {
  constructor(private readonly svc: DesignationsService) {}

  @Get('grades')
  @RequirePermissions('designation:read')
  grades(@Query() q: ListDesignationsDto) {
    return this.svc.listGrades(q.includeInactive);
  }

  @Post('grades')
  @RequirePermissions('designation:write')
  createGrade(@Body() dto: CreateGradeDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.createGrade(dto, u, m);
  }

  @Patch('grades/:id')
  @RequirePermissions('designation:write')
  updateGrade(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateGradeDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.updateGrade(id, dto, u, m);
  }

  @Delete('grades/:id')
  @HttpCode(204)
  @RequirePermissions('designation:write')
  async deleteGrade(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    await this.svc.deleteGrade(id, u, m);
  }

  @Get('designations')
  @RequirePermissions('designation:read')
  designations(@Query() q: ListDesignationsDto) {
    return this.svc.listDesignations(q);
  }

  @Post('designations')
  @RequirePermissions('designation:write')
  create(@Body() dto: CreateDesignationDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.createDesignation(dto, u, m);
  }

  @Patch('designations/:id')
  @RequirePermissions('designation:write')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDesignationDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.updateDesignation(id, dto, u, m);
  }

  @Delete('designations/:id')
  @HttpCode(204)
  @RequirePermissions('designation:write')
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    await this.svc.deleteDesignation(id, u, m);
  }
}
