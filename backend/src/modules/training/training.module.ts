import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EmployeesModule } from '../employees/employees.module';
import { Employee } from '../employees/employee.entity';
import { TrainingController } from './training.controller';
import { TrainingParticipant, TrainingSession } from './training.entity';
import { TrainingService } from './training.service';

@Module({
  imports: [TypeOrmModule.forFeature([TrainingSession, TrainingParticipant, Employee]), EmployeesModule],
  controllers: [TrainingController],
  providers: [TrainingService],
})
export class TrainingModule {}
