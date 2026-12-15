import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Employee } from '../employees/employee.entity';
import { EmployeesModule } from '../employees/employees.module';
import { Unit } from '../organisation/organisation.entity';
import { MovementsController } from './movement.controller';
import { MovementEntry, MovementLog, TransportModeRule } from './movement.entity';
import { MovementsService } from './movement.service';

@Module({
  imports: [TypeOrmModule.forFeature([TransportModeRule, MovementLog, MovementEntry, Employee, Unit]), EmployeesModule],
  controllers: [MovementsController],
  providers: [MovementsService],
  exports: [MovementsService],
})
export class MovementsModule {}
