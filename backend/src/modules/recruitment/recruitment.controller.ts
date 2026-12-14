import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, ReqMeta, RequirePermissions } from '../../common/decorators';
import { AuthUser, RequestMeta } from '../../common/types';
import { CreateRequisitionDto, ListRequisitionsDto, MonthQueryDto, UpdateRequisitionDto } from './recruitment.dto';
import { RecruitmentService } from './recruitment.service';

@ApiTags('recruitment')
@ApiBearerAuth()
@Controller('recruitment')
export class RecruitmentController {
  constructor(private readonly svc: RecruitmentService) {}

  @Get('requisitions')
  @RequirePermissions('recruitment:read')
  list(@Query() q: ListRequisitionsDto) {
    return this.svc.list(q);
  }

  @Get('dashboard')
  @RequirePermissions('recruitment:read')
  dashboard(@Query() q: MonthQueryDto) {
    return this.svc.dashboard(q.month);
  }

  @Get('export')
  @RequirePermissions('recruitment:export')
  async export(@Query() q: ListRequisitionsDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    const { buf, type } = await this.svc.exportXlsx(q, u, m);
    return new StreamableFile(buf, { type, disposition: 'attachment; filename="recruitment-kpi-tracker.xlsx"' });
  }

  @Get('requisitions/:id')
  @RequirePermissions('recruitment:read')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(id);
  }

  @Post('requisitions')
  @RequirePermissions('recruitment:write')
  create(@Body() dto: CreateRequisitionDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.create(dto, u, m);
  }

  @Patch('requisitions/:id')
  @RequirePermissions('recruitment:write')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRequisitionDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.update(id, dto, u, m);
  }

  @Delete('requisitions/:id')
  @HttpCode(204)
  @RequirePermissions('recruitment:write')
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    await this.svc.remove(id, u, m);
  }
}
