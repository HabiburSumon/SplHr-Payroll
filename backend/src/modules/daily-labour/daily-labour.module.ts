import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Employee } from '../employees/employee.entity';
import { DailyLabourController } from './daily-labour.controller';
import { DailyLabourItem, DailyLabourReport } from './daily-labour.entity';
import { DailyLabourService } from './daily-labour.service';

@Module({
  imports: [TypeOrmModule.forFeature([DailyLabourReport, DailyLabourItem, Employee])],
  controllers: [DailyLabourController],
  providers: [DailyLabourService],
  exports: [DailyLabourService],
})
export class DailyLabourModule {}
