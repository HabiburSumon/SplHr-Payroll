import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, ReqMeta, RequirePermissions } from '../../common/decorators';
import { AuthUser, RequestMeta } from '../../common/types';
import { CreateRoleDto, UpdateRoleDto } from './rbac.dto';
import { RbacService } from './rbac.service';

@ApiTags('roles')
@ApiBearerAuth()
@Controller()
export class RbacController {
  constructor(private readonly rbac: RbacService) {}

  @Get('permissions')
  @RequirePermissions('role:read')
  permissions() {
    return this.rbac.listPermissions();
  }

  @Get('roles')
  @RequirePermissions('role:read')
  roles() {
    return this.rbac.listRoles();
  }

  @Get('roles/:id')
  @RequirePermissions('role:read')
  role(@Param('id', ParseUUIDPipe) id: string) {
    return this.rbac.getRole(id);
  }

  @Post('roles')
  @RequirePermissions('role:write')
  create(@Body() dto: CreateRoleDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.rbac.createRole(dto, user, meta);
  }

  @Patch('roles/:id')
  @RequirePermissions('role:write')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoleDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.rbac.updateRole(id, dto, user, meta);
  }

  @Delete('roles/:id')
  @HttpCode(204)
  @RequirePermissions('role:write')
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    await this.rbac.deleteRole(id, user, meta);
  }
}
