import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, ReqMeta, RequirePermissions } from '../../common/decorators';
import { AuthUser, RequestMeta } from '../../common/types';
import { MonthQueryDto } from '../recruitment/recruitment.dto';
import { AcceptDto, CreateSeparationDto, ListSeparationsDto, RejectDto, SubmitResignationDto, UpdateSeparationDto } from './separation.dto';
import { SeparationsService } from './separation.service';

@ApiTags('separations')
@ApiBearerAuth()
@Controller('separations')
export class SeparationsController {
  constructor(private readonly svc: SeparationsService) {}

  @Get()
  @RequirePermissions('separation:read')
  list(@Query() q: ListSeparationsDto) {
    return this.svc.list(q);
  }

  @Get('analytics')
  @RequirePermissions('separation:read')
  analytics(@Query() q: MonthQueryDto) {
    return this.svc.analytics(q.month);
  }

  @Get('export')
  @RequirePermissions('separation:export')
  async export(@Query() q: ListSeparationsDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    const { buf, type } = await this.svc.exportXlsx(q, u, m);
    return new StreamableFile(buf, { type, disposition: 'attachment; filename="resignation-separation-record.xlsx"' });
  }

  @Get('mine')
  @RequirePermissions('separation:submit')
  mine(@CurrentUser() u: AuthUser) {
    return this.svc.mine(u);
  }

  @Post('resign')
  @RequirePermissions('separation:submit')
  resign(@Body() dto: SubmitResignationDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.submit(dto, u, m);
  }

  @Post('complete-due')
  @HttpCode(200)
  @RequirePermissions('separation:write')
  completeDue() {
    return this.svc.completeDue();
  }

  @Post()
  @RequirePermissions('separation:write')
  create(@Body() dto: CreateSeparationDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.create(dto, u, m);
  }

  @Get(':id')
  @RequirePermissions('separation:read')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(id);
  }

  @Patch(':id')
  @RequirePermissions('separation:write')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSeparationDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.update(id, dto, u, m);
  }

  @Post(':id/accept')
  @HttpCode(200)
  @RequirePermissions('separation:write')
  accept(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AcceptDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.accept(id, dto, u, m);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermissions('separation:write')
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.reject(id, dto.reason, u, m);
  }

  @Post(':id/complete')
  @HttpCode(200)
  @RequirePermissions('separation:write')
  complete(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.complete(id, u, m);
  }

  /** Owner (separation:submit) or HR (separation:write): checked in the service. */
  @Post(':id/withdraw')
  @HttpCode(200)
  withdraw(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.withdraw(id, u, m);
  }
}
