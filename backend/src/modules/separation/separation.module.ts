import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Employee } from '../employees/employee.entity';
import { SeparationsController } from './separation.controller';
import { SeparationRecord } from './separation.entity';
import { SeparationScheduler } from './separation.scheduler';
import { SeparationsService } from './separation.service';

@Module({
  imports: [TypeOrmModule.forFeature([SeparationRecord, Employee])],
  controllers: [SeparationsController],
  providers: [SeparationsService, SeparationScheduler],
  exports: [SeparationsService],
})
export class SeparationModule {}
