import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Grade } from '../designations/grade.entity';
import { EmployeesModule } from '../employees/employees.module';
import { Employee } from '../employees/employee.entity';
import { AttendanceRecord, LeaveRequest, OvertimeRequest, OvertimeRule } from '../leave-attendance/leave-attendance.entity';
import { MovementLog } from '../movements/movement.entity';
import { SeparationRecord } from '../separation/separation.entity';
import { PayrollController } from './payroll.controller';
import {
  GradeSalaryScale,
  PayComponent,
  PayRun,
  PayrollSetting,
  Payslip,
  PayslipItem,
  SalaryStructure,
  SalaryStructureItem,
} from './payroll.entity';
import { PayrollService } from './payroll.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PayComponent,
      GradeSalaryScale,
      Grade,
      PayrollSetting,
      SalaryStructure,
      SalaryStructureItem,
      PayRun,
      Payslip,
      PayslipItem,
      Employee,
      AttendanceRecord,
      LeaveRequest,
      OvertimeRule,
      OvertimeRequest,
      MovementLog,
      SeparationRecord,
    ]),
    EmployeesModule,
  ],
  controllers: [PayrollController],
  providers: [PayrollService],
  exports: [PayrollService],
})
export class PayrollModule {}
