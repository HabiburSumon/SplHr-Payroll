import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, ReqMeta, RequirePermissions } from '../../common/decorators';
import { AuthUser, RequestMeta } from '../../common/types';
import { MonthQueryDto } from '../recruitment/recruitment.dto';
import { DecisionDto, EvaluationDto, ListProbationDto, UpdateProbationDto } from './probation.dto';
import { ProbationService } from './probation.service';

@ApiTags('probation')
@ApiBearerAuth()
@Controller('probation')
export class ProbationController {
  constructor(private readonly svc: ProbationService) {}

  @Get('records')
  @RequirePermissions('probation:read')
  list(@Query() q: ListProbationDto, @CurrentUser() u: AuthUser) {
    return this.svc.list(q, u);
  }

  @Get('dashboard')
  @RequirePermissions('probation:read')
  dashboard(@Query() q: MonthQueryDto, @CurrentUser() u: AuthUser) {
    return this.svc.dashboard(q.month, u);
  }

  @Get('export')
  @RequirePermissions('probation:export')
  async export(@Query() q: ListProbationDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    const { buf, type } = await this.svc.exportXlsx(q, u, m);
    return new StreamableFile(buf, { type, disposition: 'attachment; filename="probation-tracker.xlsx"' });
  }

  @Post('sync')
  @HttpCode(200)
  @RequirePermissions('probation:write')
  sync(@CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.sync(u, m);
  }

  @Get('by-employee/:employeeId')
  @RequirePermissions('probation:read')
  byEmployee(@Param('employeeId', ParseUUIDPipe) employeeId: string, @CurrentUser() u: AuthUser) {
    return this.svc.byEmployee(employeeId, u);
  }

  @Get('records/:id')
  @RequirePermissions('probation:read')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.get(id, u);
  }

  @Patch('records/:id')
  @RequirePermissions('probation:write')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateProbationDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.update(id, dto, u, m);
  }

  @Post('records/:id/evaluations')
  @RequirePermissions('probation:evaluate')
  evaluate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EvaluationDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.evaluate(id, dto, u, m);
  }

  @Post('records/:id/decision')
  @HttpCode(200)
  @RequirePermissions('probation:write')
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.decide(id, dto, u, m);
  }
}
