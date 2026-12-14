import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Department } from '../departments/department.entity';
import { Employee } from '../employees/employee.entity';
import { Designation } from './designation.entity';
import { DesignationsController } from './designations.controller';
import { DesignationsService } from './designations.service';
import { Grade } from './grade.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Designation, Grade, Department, Employee])],
  controllers: [DesignationsController],
  providers: [DesignationsService],
  exports: [TypeOrmModule],
})
export class DesignationsModule {}
