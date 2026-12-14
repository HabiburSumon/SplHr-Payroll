import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { CurrentUser, ReqMeta, RequirePermissions } from '../../common/decorators';
import { AuthUser, RequestMeta } from '../../common/types';
import { CreateBusinessDto, CreateUnitDto, UpdateBusinessDto, UpdateSettingsDto, UpdateUnitDto } from './organisation.dto';
import { OrganisationService } from './organisation.service';
import { SettingsService } from './settings.service';

class IncludeInactiveDto {
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeInactive?: boolean;
}

@ApiTags('organisation')
@ApiBearerAuth()
@Controller()
export class OrganisationController {
  constructor(private readonly org: OrganisationService, private readonly settings: SettingsService) {}

  @Get('businesses')
  @RequirePermissions('org:read')
  list(@Query() q: IncludeInactiveDto) {
    return this.org.list(q.includeInactive);
  }

  @Post('businesses')
  @RequirePermissions('org:write')
  create(@Body() dto: CreateBusinessDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.org.createBusiness(dto, u, m);
  }

  @Patch('businesses/:id')
  @RequirePermissions('org:write')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateBusinessDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.org.updateBusiness(id, dto, u, m);
  }

  @Post('businesses/:id/units')
  @RequirePermissions('org:write')
  createUnit(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateUnitDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.org.createUnit(id, dto, u, m);
  }

  @Patch('units/:id')
  @RequirePermissions('org:write')
  updateUnit(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUnitDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.org.updateUnit(id, dto, u, m);
  }

  @Get('settings/kpi')
  @RequirePermissions('org:read')
  getSettings() {
    return this.settings.all();
  }

  @Patch('settings/kpi')
  @RequirePermissions('org:write')
  updateSettings(@Body() dto: UpdateSettingsDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.settings.update(dto.values, u, m);
  }
}
