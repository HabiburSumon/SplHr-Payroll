import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RefreshToken } from '../auth/refresh-token.entity';
import { Department } from '../departments/department.entity';
import { DepartmentsModule } from '../departments/departments.module';
import { Designation } from '../designations/designation.entity';
import { Grade } from '../designations/grade.entity';
import { User } from '../users/user.entity';
import { EmployeeScopeService } from './employee-scope.service';
import { Employee, EmployeeChange, EmployeeEducation, EmployeeExperience } from './employee.entity';
import { EmployeesController } from './employees.controller';
import { EmployeesService } from './employees.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Employee, EmployeeChange, EmployeeEducation, EmployeeExperience, Department, Designation, Grade, User, RefreshToken,
    ]),
    DepartmentsModule,
  ],
  controllers: [EmployeesController],
  providers: [EmployeesService, EmployeeScopeService],
  exports: [EmployeesService, EmployeeScopeService],
})
export class EmployeesModule {}
