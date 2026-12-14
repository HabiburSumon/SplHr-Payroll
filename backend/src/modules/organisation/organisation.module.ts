import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Employee } from '../employees/employee.entity';
import { OrganisationController } from './organisation.controller';
import { BusinessConcern, BusinessCounter, KpiSetting, Unit } from './organisation.entity';
import { OrganisationService } from './organisation.service';
import { SettingsService } from './settings.service';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([BusinessConcern, Unit, BusinessCounter, KpiSetting, Employee])],
  controllers: [OrganisationController],
  providers: [OrganisationService, SettingsService],
  exports: [OrganisationService, SettingsService, TypeOrmModule],
})
export class OrganisationModule {}
