import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { Employee } from '../employees/employee.entity';
import { EmployeesModule } from '../employees/employees.module';
import { User } from '../users/user.entity';
import { LeaveAttendanceController } from './leave-attendance.controller';
import {
  ApprovalDelegation,
  AttendanceCorrection,
  AttendanceRecord,
  Holiday,
  LeaveBalance,
  LeaveRequest,
  LeaveTypeConfig,
  OvertimeRequest,
  OvertimeRule,
  Shift,
  ShiftAssignment,
  ShiftSwapRequest,
} from './leave-attendance.entity';
import { LeaveAttendanceService } from './leave-attendance.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      LeaveRequest,
      LeaveBalance,
      AttendanceRecord,
      Shift,
      ShiftAssignment,
      ShiftSwapRequest,
      Holiday,
      LeaveTypeConfig,
      OvertimeRule,
      OvertimeRequest,
      AttendanceCorrection,
      ApprovalDelegation,
      Employee,
      User,
    ]),
    EmployeesModule,
    AuditModule,
  ],
  controllers: [LeaveAttendanceController],
  providers: [LeaveAttendanceService],
  exports: [LeaveAttendanceService],
})
export class LeaveAttendanceModule {}
