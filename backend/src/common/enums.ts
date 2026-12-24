export enum DataScope {
  OWN = 'own',
  TEAM = 'team',
  DEPARTMENT = 'department',
  ALL = 'all',
}

export const SCOPE_RANK: Record<DataScope, number> = {
  [DataScope.OWN]: 0,
  [DataScope.TEAM]: 1,
  [DataScope.DEPARTMENT]: 2,
  [DataScope.ALL]: 3,
};

export enum UserStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

export enum EmploymentType {
  PERMANENT = 'permanent',
  PROBATION = 'probation',
  CONTRACTUAL = 'contractual',
  PART_TIME = 'part_time',
  INTERN = 'intern',
}

export enum EmployeeStatus {
  ACTIVE = 'active',
  ON_NOTICE = 'on_notice',
  SEPARATED = 'separated',
  INACTIVE = 'inactive',
}

export enum Gender {
  MALE = 'male',
  FEMALE = 'female',
  OTHER = 'other',
}

export enum MaritalStatus {
  SINGLE = 'single',
  MARRIED = 'married',
}
