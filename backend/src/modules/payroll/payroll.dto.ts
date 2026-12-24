import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationDto } from '../../common/dto/pagination.dto';

export class SavePayComponentDto {
  @IsString()
  @Matches(/^[A-Z0-9_]{2,30}$/, { message: 'Code must be 2-30 uppercase letters, digits, or underscores' })
  code: string;

  @IsString()
  @MaxLength(120)
  name: string;

  @IsIn(['earning', 'deduction'])
  category: 'earning' | 'deduction';

  @IsIn(['fixed', 'percentage'])
  calcType: 'fixed' | 'percentage';

  @IsNumber()
  @Min(0)
  @Max(10_000_000)
  defaultValue: number;

  @IsOptional()
  @IsIn(['basic', 'gross'])
  percentBase?: 'basic' | 'gross' | null;

  @IsOptional()
  @IsBoolean()
  isTaxable?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9999)
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;
}

export class UpdatePayComponentDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsIn(['fixed', 'percentage'])
  calcType?: 'fixed' | 'percentage';

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(10_000_000)
  defaultValue?: number;

  @IsOptional()
  @IsIn(['basic', 'gross'])
  percentBase?: 'basic' | 'gross' | null;

  @IsOptional()
  @IsBoolean()
  isTaxable?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9999)
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;
}

export class SaveGradeScaleDto {
  @IsNumber()
  @Min(0)
  defaultGross: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  basicPercent: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  houseRentPercent: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  medicalPercent: number;

  @IsNumber()
  @Min(0)
  conveyanceFixed: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(50)
  pfPercent?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(50)
  taxPercent?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}

export class StructureItemInputDto {
  @IsUUID()
  componentId: string;

  @IsIn(['fixed', 'percentage'])
  calcType: 'fixed' | 'percentage';

  @IsNumber()
  @Min(0)
  @Max(10_000_000)
  rateOrAmount: number;

  @IsOptional()
  @IsIn(['basic', 'gross'])
  percentBase?: 'basic' | 'gross' | null;

  @IsOptional()
  @IsBoolean()
  isTaxable?: boolean;
}

export class AssignSalaryStructureDto {
  @IsUUID()
  employeeId: string;

  @IsNumber()
  @Min(0)
  @Max(100_000_000)
  grossSalary: number;

  @IsIn(['bank_transfer', 'cash', 'cheque', 'mobile_banking'])
  paymentMethod: 'bank_transfer' | 'cash' | 'cheque' | 'mobile_banking';

  @IsDateString()
  effectiveFrom: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => StructureItemInputDto)
  items: StructureItemInputDto[];
}

export class BulkAssignSalaryDto {
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  employeeIds?: string[];

  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsOptional()
  @IsUUID()
  gradeId?: string;

  @IsNumber()
  @Min(0)
  @Max(100_000_000)
  grossSalary: number;

  @IsIn(['bank_transfer', 'cash', 'cheque', 'mobile_banking'])
  paymentMethod: 'bank_transfer' | 'cash' | 'cheque' | 'mobile_banking';

  @IsDateString()
  effectiveFrom: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => StructureItemInputDto)
  items: StructureItemInputDto[];
}

export class ListStructuresDto extends PaginationDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsUUID()
  businessId?: string;

  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsOptional()
  @IsString()
  employmentType?: string;

  @IsOptional()
  @IsString()
  status?: string;
}

export class CashSplitOverrideDto {
  @IsUUID()
  employeeId: string;

  @IsNumber()
  @Min(0)
  @Max(100_000_000)
  cashAmount: number;
}

export class CreatePayRunDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must be YYYY-MM' })
  month: string;

  @IsOptional()
  @IsUUID()
  businessId?: string;

  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsOptional()
  @IsDateString()
  paymentDate?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  workingDays?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  monthDivisor?: number;

  @IsOptional()
  @IsBoolean()
  includeOnNotice?: boolean;

  @IsOptional()
  @IsBoolean()
  includeSeparatedSettlement?: boolean;

  @IsOptional()
  @IsBoolean()
  includeConveyance?: boolean;

  @IsOptional()
  @IsBoolean()
  conveyanceTaxable?: boolean;

  @IsOptional()
  @IsIn(['project_wise', 'beftn', 'cash'])
  sheetType?: 'project_wise' | 'beftn' | 'cash';

  @IsOptional()
  @IsBoolean()
  includeAllAsCash?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CashSplitOverrideDto)
  cashSplits?: CashSplitOverrideDto[];

  @IsOptional()
  @IsBoolean()
  saveCashDefaults?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}

export class ListPayRunsDto extends PaginationDto {
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month?: string;

  @IsOptional()
  @IsUUID()
  businessId?: string;

  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsOptional()
  @IsIn(['draft', 'under_review', 'approved', 'paid', 'locked'])
  status?: 'draft' | 'under_review' | 'approved' | 'paid' | 'locked';

  @IsOptional()
  @IsIn(['project_wise', 'beftn', 'cash'])
  sheetType?: 'project_wise' | 'beftn' | 'cash';
}

export class TransitionPayRunDto {
  @IsOptional()
  @IsDateString()
  paymentDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}

export class PayslipItemAdjustmentDto {
  @IsOptional()
  @IsUUID()
  componentId?: string | null;

  @IsString()
  @MaxLength(30)
  code: string;

  @IsString()
  @MaxLength(120)
  name: string;

  @IsIn(['earning', 'deduction'])
  category: 'earning' | 'deduction';

  @IsNumber()
  @Min(0)
  @Max(100_000_000)
  amount: number;

  @IsOptional()
  @IsBoolean()
  isTaxable?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string | null;
}

export class UpdatePayslipAdjustmentsDto {
  @IsOptional()
  @IsIn(['bank_transfer', 'cash', 'cheque', 'mobile_banking'])
  paymentMethod?: 'bank_transfer' | 'cash' | 'cheque' | 'mobile_banking';

  @IsOptional()
  @IsBoolean()
  isFinalSettlement?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PayslipItemAdjustmentDto)
  items?: PayslipItemAdjustmentDto[];
}

export class ListPayslipsDto extends PaginationDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month?: string;

  @IsOptional()
  @IsUUID()
  payRunId?: string;

  @IsOptional()
  @IsUUID()
  businessId?: string;

  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsOptional()
  @IsString()
  employmentType?: string;

  @IsOptional()
  @IsString()
  employeeStatus?: string;

  @IsOptional()
  @IsIn(['draft', 'under_review', 'approved', 'paid', 'locked'])
  payStatus?: 'draft' | 'under_review' | 'approved' | 'paid' | 'locked';
}

export class PayrollReportQueryDto {
  @IsIn(['summary', 'bank_advice', 'tax_ait', 'pf_report', 'department_cost'])
  report: 'summary' | 'bank_advice' | 'tax_ait' | 'pf_report' | 'department_cost';

  @IsIn(['pdf', 'docx', 'xlsx', 'xlsx_raw', 'csv'])
  format: 'pdf' | 'docx' | 'xlsx' | 'xlsx_raw' | 'csv';

  @IsOptional()
  @IsUUID()
  payRunId?: string;

  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month?: string;

  @IsOptional()
  @IsUUID()
  businessId?: string;

  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsOptional()
  @Transform(({ value }) => value !== 'false' && value !== false)
  @IsBoolean()
  letterhead?: boolean;
}

export class LetterheadQueryDto {
  @IsOptional()
  @Transform(({ value }) => value !== 'false' && value !== false)
  @IsBoolean()
  letterhead?: boolean;
}

export class PayRunExportQueryDto extends LetterheadQueryDto {
  @IsOptional()
  @IsIn(['xlsx', 'pdf', 'csv'])
  format?: 'xlsx' | 'pdf' | 'csv';
}

export class UpdatePayrollSettingsDto {
  @IsInt()
  @Min(1)
  @Max(31)
  monthDivisor: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  basicPercent: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  houseRentPercent: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  medicalPercent: number;

  @IsNumber()
  @Min(0)
  @Max(50)
  pfPercent: number;

  @IsString()
  @MaxLength(10)
  beftnTxCode: string;
}

export class UpdatePayslipFormulaDto {
  @IsNumber()
  @Min(0)
  salary: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(31)
  payableDays?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  splAllowance?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  conveyance?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  arrear?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  others?: number;

  @IsOptional()
  @IsBoolean()
  pfEnabled?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  loanAdvance?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  incomeTax?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  administrative?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  cashAmount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  mobileBill?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}

export class ImportAdjustmentsQueryDto {
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  dryRun?: boolean;
}
