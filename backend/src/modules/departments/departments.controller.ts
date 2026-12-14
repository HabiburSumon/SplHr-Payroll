import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { CurrentUser, ReqMeta, RequirePermissions } from '../../common/decorators';
import { AuthUser, RequestMeta } from '../../common/types';
import { CreateDepartmentDto, UpdateDepartmentDto } from './departments.dto';
import { DepartmentsService } from './departments.service';

class IncludeInactiveDto {
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeInactive?: boolean;
}

@ApiTags('departments')
@ApiBearerAuth()
@Controller('departments')
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  @Get()
  @RequirePermissions('department:read')
  list(@Query() q: IncludeInactiveDto) {
    return this.departments.list(q.includeInactive);
  }

  @Get('tree')
  @RequirePermissions('department:read')
  tree(@Query() q: IncludeInactiveDto) {
    return this.departments.tree(q.includeInactive);
  }

  @Get(':id')
  @RequirePermissions('department:read')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.departments.get(id);
  }

  @Get(':id/employees')
  @RequirePermissions('department:read')
  listEmployees(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.departments.listEmployees(id, user);
  }

  @Post()
  @RequirePermissions('department:write')
  create(@Body() dto: CreateDepartmentDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.departments.create(dto, user, meta);
  }

  @Patch(':id')
  @RequirePermissions('department:write')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDepartmentDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.departments.update(id, dto, user, meta);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('department:write')
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('force') force: string | undefined,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.departments.remove(id, force === 'true', user, meta);
  }
}
