import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser, ReqMeta } from '../../common/decorators';
import { AuthUser, RequestMeta } from '../../common/types';
import { ReviewsService } from './reviews.service';

class ReviewDto {
  @IsOptional() @IsString() @MaxLength(5000) keyObservations?: string;
  @IsOptional() @IsString() @MaxLength(5000) challenges?: string;
  @IsOptional() @IsString() @MaxLength(5000) attentionAreas?: string;
  @IsOptional() @IsString() @MaxLength(5000) correctiveActions?: string;
}

/** Month-end review notes. Access follows `<module>:read` / `<module>:write`, checked in the service. */
@ApiTags('reviews')
@ApiBearerAuth()
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly svc: ReviewsService) {}

  @Get(':module/:month')
  get(@Param('module') module: string, @Param('month') month: string, @CurrentUser() u: AuthUser) {
    return this.svc.get(module, month, u);
  }

  @Put(':module/:month')
  save(@Param('module') module: string, @Param('month') month: string, @Body() body: ReviewDto, @CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) {
    return this.svc.save(module, month, body, u, m);
  }
}
