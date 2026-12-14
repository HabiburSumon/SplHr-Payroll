import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Department } from '../departments/department.entity';
import { BusinessConcern, Unit } from '../organisation/organisation.entity';
import { RecruitmentController } from './recruitment.controller';
import { RecruitmentService } from './recruitment.service';
import { Requisition } from './requisition.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Requisition, Department, BusinessConcern, Unit])],
  controllers: [RecruitmentController],
  providers: [RecruitmentService],
})
export class RecruitmentModule {}
