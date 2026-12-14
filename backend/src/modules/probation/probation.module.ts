import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EmployeesModule } from '../employees/employees.module';
import { Employee, EmployeeChange } from '../employees/employee.entity';
import { SeparationModule } from '../separation/separation.module';
import { ProbationController } from './probation.controller';
import { ProbationEvaluation, ProbationRecord } from './probation.entity';
import { ProbationService } from './probation.service';

@Module({
  imports: [TypeOrmModule.forFeature([ProbationRecord, ProbationEvaluation, Employee, EmployeeChange]), EmployeesModule, SeparationModule],
  controllers: [ProbationController],
  providers: [ProbationService],
})
export class ProbationModule {}
