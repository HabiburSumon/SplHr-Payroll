import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, Length } from 'class-validator';
import { CurrentUser, ReqMeta, RequirePermissions } from '../../common/decorators';
import { AuthUser, RequestMeta } from '../../common/types';
import { MonthQueryDto } from '../recruitment/recruitment.dto';
import { AddParticipantsDto, CreateSessionDto, EmployeeSummaryDto, ListSessionsDto, UpdateParticipantDto, UpdateSessionDto } from './training.dto';
import { TrainingService } from './training.service';

class ExportQueryDto {
  @IsOptional() @IsString() @Length(7, 7) month?: string;
  @IsOptional() @IsString() category?: string;
}

@ApiTags('training')
@ApiBearerAuth()
@Controller('training')
export class TrainingController {
  constructor(private readonly svc: TrainingService) {}

  @Get('sessions')
  @RequirePermissions('training:read')
  list(@Query() q: ListSessionsDto, @CurrentUser() u: AuthUser) {
    return this.svc.listSessions(q, u);
  }

  @Get('dashboard')
  @RequirePermissions('training:read')
  dashboard(@Query() q: MonthQueryDto, @CurrentUser() u: AuthUser) {
    return this.svc.dashboard(q.month, u);
  }

  @Get('employee-summary')
  @RequirePermissions('training:read')
  summary(@Query() q: EmployeeSummaryDto, @CurrentUser() u: AuthUser) {
    return this.svc.employeeSummary(q, u);
  }

  @Get('export')
  @RequirePermissions('training:export')
  async export(@Query() q: ExportQueryDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    const { buf, type } = await this.svc.exportXlsx(q, u, m);
    return new StreamableFile(buf, { type, disposition: 'attachment; filename="training-tracker.xlsx"' });
  }

  @Post('sessions')
  @RequirePermissions('training:write')
  create(@Body() dto: CreateSessionDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.createSession(dto, u, m);
  }

  @Get('sessions/:id')
  @RequirePermissions('training:read')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.getSession(id, u);
  }

  @Patch('sessions/:id')
  @RequirePermissions('training:write')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSessionDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.updateSession(id, dto, u, m);
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @RequirePermissions('training:write')
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    await this.svc.deleteSession(id, u, m);
  }

  @Post('sessions/:id/participants')
  @HttpCode(200)
  @RequirePermissions('training:write')
  addParticipants(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddParticipantsDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.addParticipants(id, dto, u, m);
  }

  @Patch('sessions/:id/participants/:pid')
  @RequirePermissions('training:write')
  updateParticipant(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('pid', ParseUUIDPipe) pid: string,
    @Body() dto: UpdateParticipantDto,
    @CurrentUser() u: AuthUser,
    @ReqMeta() m: RequestMeta,
  ) {
    return this.svc.updateParticipant(id, pid, dto, u, m);
  }

  @Delete('sessions/:id/participants/:pid')
  @HttpCode(204)
  @RequirePermissions('training:write')
  async removeParticipant(@Param('id', ParseUUIDPipe) id: string, @Param('pid', ParseUUIDPipe) pid: string, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    await this.svc.removeParticipant(id, pid, u, m);
  }
}
