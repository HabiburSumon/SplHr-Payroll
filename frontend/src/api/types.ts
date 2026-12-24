export type DataScope = 'own' | 'team' | 'department' | 'all';
export type EmploymentType = 'permanent' | 'probation' | 'contractual' | 'part_time' | 'intern';
export type EmployeeStatus = 'active' | 'on_notice' | 'separated' | 'inactive';

export interface Me {
  id: string;
  email: string;
  employeeId: string | null;
  photoUrl: string | null;
  roles: string[];
  permissions: string[];
  scope: DataScope;
  mustChangePassword: boolean;
}

export interface Page<T> {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export interface Department {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  headEmployeeId: string | null;
  costCenter: string | null;
  isActive: boolean;
}

export interface DepartmentNode {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  costCenter: string | null;
  isActive: boolean;
  head: { id: string; employeeNo: string; name: string } | null;
  headcount: number;
  children: DepartmentNode[];
}

export interface DepartmentEmployeeRow {
  id: string;
  employeeNo: string;
  firstName: string;
  lastName: string | null;
  workEmail: string | null;
  phone: string | null;
  secondaryPhone?: string | null;
  photoUrl: string | null;
  status: EmployeeStatus;
  employmentType: EmploymentType;
  joiningDate: string;
  designation: { id: string; name: string } | null;
  grade: { id: string; code: string; name: string } | null;
  manager: { id: string; employeeNo: string; firstName: string; lastName: string | null } | null;
}

export interface Grade {
  id: string;
  code: string;
  name: string;
  level: number;
  isActive: boolean;
}

export interface Designation {
  id: string;
  name: string;
  gradeId: string | null;
  departmentId: string | null;
  grade: Grade | null;
  department: Department | null;
  isActive: boolean;
  employeeCount: number;
}

export interface EmployeeRow {
  id: string;
  employeeNo: string;
  firstName: string;
  lastName: string | null;
  workEmail: string | null;
  phone: string | null;
  secondaryPhone?: string | null;
  status: EmployeeStatus;
  employmentType: EmploymentType;
  joiningDate: string;
  business?: { id: string; code: string; name?: string } | null;
  unit?: { id: string; name: string } | null;
  department: { id: string; name: string; code: string } | null;
  designation: { id: string; name: string } | null;
  manager: { id: string; firstName: string; lastName: string | null; employeeNo: string } | null;
}

export interface Education {
  id: string;
  degree: string;
  institution: string;
  fieldOfStudy: string | null;
  passingYear: number | null;
  result: string | null;
}

export interface Experience {
  id: string;
  company: string;
  title: string;
  fromDate: string | null;
  toDate: string | null;
  notes: string | null;
}

export interface EmployeeDetail extends EmployeeRow {
  photoUrl: string | null;
  dateOfBirth: string | null;
  gender: 'male' | 'female' | 'other' | null;
  bloodGroup: string | null;
  religion?: string | null;
  maritalStatus?: 'single' | 'married' | null;
  spouseName?: string | null;
  nid: string | null;
  bankAccountNumber: string | null;
  sensitiveVisible: boolean;
  personalEmail: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  emergencyContactRelation: string | null;
  presentAddress: string | null;
  permanentAddress: string | null;
  tin: string | null;
  bankName: string | null;
  bankBranch: string | null;
  bankAccountName: string | null;
  routingBranchCode?: string | null;
  pfEnabled?: boolean;
  defaultSalary?: number;
  defaultCashAmount?: number;
  defaultIncomeTax?: number;
  projectLocation?: string | null;
  probationEndDate: string | null;
  confirmationDate: string | null;
  workLocation: string | null;
  businessId: string | null;
  unitId: string | null;
  departmentId: string | null;
  designationId: string | null;
  gradeId: string | null;
  managerId: string | null;
  grade: Grade | null;
  education: Education[];
  experience: Experience[];
}

export interface EmployeeChange {
  id: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  changedByEmail: string | null;
  changedAt: string;
}

export interface Role {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  dataScope: DataScope;
  permissions: string[];
  userCount: number;
}

export interface Permission {
  id: string;
  code: string;
  module: string;
  description: string;
}

export interface UserRow {
  id: string;
  email: string;
  status: 'active' | 'inactive';
  employeeId: string | null;
  mustChangePassword: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  roles: { id: string; name: string }[];
}

export interface AuditRow {
  id: string;
  action: string;
  actorEmail: string | null;
  entity: string | null;
  entityId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip: string | null;
  createdAt: string;
}

export interface ImportReport {
  dryRun: boolean;
  total: number;
  valid: number;
  created: number;
  errors: { row: number; messages: string[] }[];
}

export interface DocxProjectMappingSuggestion {
  sourceName: string;
  suggestedText: string | null;
  rowCount: number;
  matchedDepartmentId: string | null;
  matchedDepartmentName: string | null;
}

export interface DocxPreviewRow {
  rowNumber: number;
  projectName: string;
  projectSuggestion: string | null;
  slNo: string;
  employeeNo: string;
  name: string;
  firstName: string;
  lastName: string | null;
  designation: string;
  designationSuggestion: string | null;
  phoneRaw: string;
  phone: string | null;
  phoneValid: boolean;
  secondaryPhoneRaw: string | null;
  secondaryPhone: string | null;
  secondaryPhoneValid: boolean | null;
  secondaryPhoneRow: number | null;
  remarks: string | null;
  warnings: string[];
  errors: string[];
  action: 'new' | 'update' | 'warning';
  existingEmployeeId: string | null;
  existingEmployeeName: string | null;
}

export interface DocxPreviewReport {
  fileName: string;
  bannerLines: string[];
  headersDetected: string[];
  summary: {
    totalRows: number;
    employeesCount: number;
    newCount: number;
    updateCount: number;
    secondaryMergedCount: number;
    warningCount: number;
    invalidCount: number;
  };
  projects: DocxProjectMappingSuggestion[];
  rows: DocxPreviewRow[];
}

export interface DocxCommitReport {
  imported: number;
  updated: number;
  skipped: number;
  mergedContacts: number;
  createdDepartments: string[];
  errors: { row: number; employeeNo: string; message: string }[];
}

// ------------------------------------------------------------- phase 2
export type Light = 'green' | 'yellow' | 'red';

export interface Kpi {
  key: string;
  item: string;
  target: string;
  actual: number | string | null;
  unit?: string;
  detail?: string;
  light: Light | null;
  label: string;
}

export interface Business {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  headcount: number;
  units: { id: string; businessId: string; name: string; isActive: boolean }[];
}

export interface Requisition {
  id: string;
  reqNo: string;
  requisitionDate: string;
  businessId: string | null;
  unitId: string | null;
  business: { code: string; name: string } | null;
  unit: { name: string } | null;
  departmentId: string;
  department: { id: string; name: string };
  position: string;
  gradeLevel: string | null;
  vacancyQty: number;
  requestedBy: string;
  recruitmentOwner: string | null;
  critical: boolean;
  jobCircularDate: string | null;
  source: string | null;
  cvShortlistedDate: string | null;
  firstInterviewDate: string | null;
  secondInterviewDate: string | null;
  offerDate: string | null;
  offerDecision: 'pending' | 'accepted' | 'rejected' | null;
  joiningDate: string | null;
  status: string;
  delayReason: string | null;
  remarks: string | null;
  totalDaysToFill: number | null;
  totalDaysLabel: string;
  ageDays: number | null;
  withinKpi: boolean | null;
}

export interface GroupRow {
  name: string;
  requisitions: number;
  offers: number;
  accepted: number;
  offerAcceptancePct: number | null;
  joined: number;
  open: number;
  delayed: number;
  avgDaysToFill: number | null;
}
export interface RecruitmentDashboard {
  month: string;
  asOf: string;
  window: { kpis: string; analysis: string };
  kpis: Kpi[];
  aging: { key: string; label: string; positions: number; vacancies: number; items: { id: string; reqNo: string; position: string; department: string; owner: string; critical: boolean; ageDays: number; status: string; filledOn: string | null }[] }[];
  sources: GroupRow[];
  delayReasons: { reason: string; open: number; closed: number; total: number }[];
  departments: GroupRow[];
  owners: GroupRow[];
}

export interface ProbationRow {
  id: string;
  employeeId: string;
  employeeNo: string;
  name: string;
  business: string | null;
  unit: string | null;
  department: string | null;
  designation: string | null;
  managerId: string | null;
  manager: string | null;
  joiningDate: string;
  probationMonths: number;
  probationPeriod: string;
  originalEndDate: string;
  endDate: string;
  daysToEnd: number | null;
  evaluationReceived: 'Yes' | 'Pending';
  evaluationState: string;
  status: string;
  displayStatus: string;
  confirmationStatus: string;
  confirmationDate: string | null;
  extensionPeriod: string | null;
  extensionReason: string | null;
  finalDecision: string;
  finalDecisionLabel: string;
  remarks: string | null;
  evaluations?: { id: string; evaluatorEmail: string | null; recommendation: string; createdAt: string; ratings: Record<string, { rating: number; comment?: string }> }[];
}
export interface ProbationDashboard {
  month: string;
  kpis: Kpi[];
  departments: { department: string; underProbation: number; due: number; confirmed: number; extended: number; pending: number; confirmationRatePct: number | null; light: Light | null; note: string }[];
  pendingEvaluations: { id: string; employeeNo: string; name: string; department: string; manager: string; endDate: string; state: string; daysToEnd: number }[];
  managers: { manager: string; activeProbations: number; overdue: number; pending: number; lateSubmissions: number }[];
  extensions: { id: string; employeeNo: string; name: string; department: string; manager: string; months: number; reason: string; decidedOn: string }[];
  exits: { id: string; employeeNo: string; name: string; department: string; manager: string; outcome: string; closedOn: string }[];
  risks: { indicator: string; meaning: string; triggered: boolean; value: number | null; threshold: string }[];
  insights: { maxExtensionsDepartment: { name: string; count: number } | null; evaluationsOnTimePct: number | null; managersDelayingRepeatedly: string[] };
}

export interface TrainingSession {
  id: string;
  sessionNo: string;
  topic: string;
  category: string;
  categoryLabel?: string;
  trainingDate: string;
  durationHours: number;
  trainer: string;
  source: 'internal' | 'external';
  nature: 'mandatory' | 'development';
  status: 'planned' | 'completed' | 'cancelled';
  businessImpact: string | null;
  followUpRequired: boolean | null;
  remarks: string | null;
  enrolled?: number;
  present?: number;
  participants?: {
    id: string; employeeId: string; employeeNo: string; name: string; department: string | null; attendance: 'present' | 'absent';
    preScore: number | null; postScore: number | null; feedbackScore: number | null; evaluation: string | null; suggestedEvaluation: string | null; remarks: string | null;
  }[];
}
export interface TrainingDashboard {
  month: string;
  window: { kpis: string; analysis: string };
  kpis: Kpi[];
  departments: { department: string; totalEmployees: number; trained: number; coveragePct: number | null; totalHours: number; avgHoursPerEmployee: number; light: Light | null; status: string; action: string }[];
  categories: { category: string; label: string; sessions: number; participants: number; hours: number; internal: number; external: number }[];
  effectiveness: { sessionId: string; topic: string; participants: number; feedbackScore: number | null; avgPreScore: number | null; avgPostScore: number | null; avgGain: number | null; knowledgeImprovement: string; businessImpact: string | null; followUpRequired: boolean }[];
  totals: { employees: number; trainedYtd: number; hoursYtd: number };
}
export interface HoursRow {
  id: string; employeeNo: string; name: string; department: string | null; designation: string | null; monthHours: number; ytdHours: number; targetHours: number; gap: number; light: Light; status: string;
}

export interface SeparationRow {
  id: string;
  employeeId: string;
  status: 'submitted' | 'accepted' | 'completed' | 'withdrawn' | 'rejected';
  resignationDate: string;
  lastWorkingDate: string;
  reasonForLeaving: string;
  exitCategory: 'voluntary' | 'involuntary';
  replacementRequired: boolean;
  criticalPosition: boolean;
  exitInterviewCompleted: boolean;
  remarks: string | null;
  completedOn: string | null;
  lengthOfService: string;
  snapshot: { employeeNo: string; name: string; business: string | null; unit: string | null; department: string | null; designation: string | null; grade: string | null; manager: string | null; joiningDate: string };
}
export interface SeparationAnalytics {
  month: string;
  month_summary: { resignations: number; exits: number; voluntary: number; involuntary: number };
  ytd: { resignations: number; exits: number; voluntaryPct: number | null; avgHeadcount: number; attritionRatePct: number | null; avgServiceMonths: number | null; under12MonthsPct: number | null; criticalPositionExits: number; replacementRequired: number; exitInterviewPct: number | null };
  reasons: { reason: string; count: number; pct: number | null }[];
  departments: { department: string; resignations: number; voluntary: number; involuntary: number; critical: number; avgServiceMonths: number | null }[];
  trend: { month: string; resignations: number; exits: number }[];
}

export type LeaveType = 'annual' | 'casual' | 'sick' | 'maternity' | 'paternity' | 'marriage' | 'bereavement' | 'compensatory' | 'unpaid' | 'study' | 'other';
export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type AttendanceStatus = 'present' | 'absent' | 'late' | 'half_day' | 'on_leave' | 'holiday' | 'weekend';
export type AttendanceSource = 'manual' | 'web' | 'biometric';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface LeaveRequest {
  id: string;
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  department: string | null;
  designation?: string | null;
  type: LeaveType;
  typeLabel: string;
  fromDate: string;
  toDate: string;
  days: number;
  requestedDays?: number | null;
  approvedFromDate?: string | null;
  approvedToDate?: string | null;
  isHalfDay: boolean;
  halfDayPeriod: 'first_half' | 'second_half' | null;
  attachmentUrl: string | null;
  status: LeaveStatus;
  approvalLevel: number;
  requiredLevels: number;
  l1ApprovedBy?: string | null;
  l1ApprovedByName?: string | null;
  l1ApprovedAt?: string | null;
  l1ApprovedDays?: number | null;
  l1Note?: string | null;
  l2ApprovedBy?: string | null;
  l2ApprovedByName?: string | null;
  l2ApprovedAt?: string | null;
  l2Note?: string | null;
  reason: string | null;
  approvedBy: string | null;
  approvedByName?: string | null;
  approvedAt: string | null;
  rejectedBy?: string | null;
  rejectedByName?: string | null;
  rejectionReason: string | null;
  approvalStageLabel?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LeaveBalance {
  id: string;
  employeeId: string;
  year: number;
  type: LeaveType;
  typeLabel: string;
  entitled: number;
  carriedForward: number;
  taken: number;
  balance: number;
}

export interface LeaveTypeConfig {
  id: string;
  type: LeaveType;
  name: string;
  isPaid: boolean;
  yearlyEntitlement: number;
  accrualMethod: 'annual_upfront' | 'monthly';
  carryForwardLimit: number;
  encashable: boolean;
  encashmentLimit: number;
  eligibleGender: 'all' | 'female' | 'male';
  eligibleEmploymentTypes: string[];
  minServiceMonths: number;
  allowNegativeBalance: boolean;
  requiresAttachment: boolean;
  employeeGroup: string | null;
  departmentId: string | null;
  employmentType: string | null;
  isActive: boolean;
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  department: string | null;
  designation?: string | null;
  date: string;
  status: AttendanceStatus;
  shiftId: string | null;
  source: AttendanceSource;
  checkIn: string | null;
  checkOut: string | null;
  checkInIp: string | null;
  checkInLocation: string | null;
  checkOutIp: string | null;
  checkOutLocation: string | null;
  workHours: number;
  overtimeHours: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  isExempt: boolean;
  exemptionReason: string | null;
  leaveRequestId: string | null;
  remarks: string | null;
  recordedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceSummaryRow {
  id: string;
  employeeNo: string;
  name: string;
  department: string | null;
  designation: string | null;
  workingDays: number;
  monthDivisor?: number;
  totalCash?: number;
  totalBank?: number;
  totalPfContribution?: number;
  present: number;
  absent: number;
  late: number;
  earlyLeaves: number;
  halfDay: number;
  onLeave: number;
  attendancePct: number;
  totalWorkHours: number;
  totalOvertime: number;
  approvedOtHours: number;
  weightedOtHours: number;
  lateDeductionType: string;
  lateDeductionDays: number;
  unpaidLeaveDays: number;
}

export interface ShiftRow {
  id: string;
  code: string;
  name: string;
  startTime: string;
  endTime: string;
  graceMinutes: number;
  breakMinutes: number;
  weeklyOffDays: number[];
  isNightShift: boolean;
  isRotating: boolean;
  isActive: boolean;
}

export interface ShiftAssignmentRow {
  id: string;
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  department: string | null;
  shiftId: string;
  shiftName: string;
  shiftCode: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  remarks: string | null;
}

export interface ShiftSwapRow {
  id: string;
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  targetEmployeeId: string | null;
  targetEmployeeName: string | null;
  requestedShiftId: string;
  requestedShiftName: string;
  swapDate: string;
  endDate: string | null;
  reason: string | null;
  status: ApprovalStatus;
  reviewNote: string | null;
}

export interface HolidayRow {
  id: string;
  name: string;
  date: string;
  type: 'national' | 'festival' | 'company';
  location: string | null;
  isWorkingHoliday: boolean;
  description: string | null;
}

export interface OvertimeRuleRow {
  id: string;
  name: string;
  employmentType: string | null;
  weekdayRate: number;
  weekendRate: number;
  holidayRate: number;
  dailyLimitHours: number;
  weeklyLimitHours: number;
  monthlyLimitHours: number;
  lateThresholdCount: number;
  lateDeductionType: 'none' | 'leave' | 'salary';
  lateDeductionDays: number;
  autoCalculate: boolean;
  isActive: boolean;
}

export interface OvertimeRequestRow {
  id: string;
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  department: string | null;
  date: string;
  hours: number;
  rateMultiplier: number;
  dayType: 'weekday' | 'weekend' | 'holiday';
  reason: string | null;
  status: ApprovalStatus;
  reviewNote: string | null;
}

export interface AttendanceCorrectionRow {
  id: string;
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  department: string | null;
  date: string;
  kind: 'correction' | 'official_duty' | 'permission';
  requestedStatus: AttendanceStatus;
  requestedCheckIn: string | null;
  requestedCheckOut: string | null;
  reason: string;
  status: ApprovalStatus;
  reviewNote: string | null;
}

export interface DelegationRow {
  id: string;
  delegatorUserId: string;
  delegatorEmail: string;
  delegateUserId: string;
  delegateEmail: string;
  fromDate: string;
  toDate: string;
  isActive: boolean;
}

export interface ReportResult {
  title: string;
  headers: string[];
  widths: number[];
  rows: (string | number | null)[][];
}

export interface LeaveDashboard {
  month: string;
  kpis: Kpi[];
  leaveTypes: { type: LeaveType; label: string; requests: number; approved: number; pending: number; rejected: number; daysTaken: number }[];
  departmentSummary: { department: string; employees: number; totalDays: number; pendingRequests: number }[];
  balances: { type: LeaveType; label: string; totalEntitled: number; totalTaken: number; totalBalance: number; avgBalance: number }[];
}

export type NotificationCategory =
  | 'employee'
  | 'training'
  | 'probation'
  | 'separation'
  | 'account'
  | 'department'
  | 'recruitment'
  | 'leave'
  | 'attendance'
  | 'payroll';

export interface NotificationRow {
  id: string;
  userId: string;
  category: NotificationCategory;
  action: string;
  title: string;
  message: string;
  link: string | null;
  actorUserId: string | null;
  actorEmail: string | null;
  entity: string | null;
  entityId: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface UnreadNotificationSummary {
  count: number;
  byCategory: Partial<Record<NotificationCategory, number>>;
}

export interface NotificationsPage extends Page<NotificationRow> {
  unreadCount: number;
  byCategory: Partial<Record<NotificationCategory, number>>;
}

export interface TransportModeRule {
  id: string;
  tierName: string;
  designationKeywords: string[];
  designationId: string | null;
  designation?: { id: string; name: string } | null;
  allowedModes: string[];
  priority: number;
  isActive: boolean;
}

export interface MovementEntryRow {
  id: string;
  entryDate: string;
  fromLocation: string;
  toLocation: string;
  purpose: string;
  transportModes: string[];
  officeVehicleUsed: boolean;
  isFixedConveyance?: boolean;
  deviationNote: string | null;
  amount: number;
  attachmentUrl: string | null;
  sortOrder: number;
}

export interface MovementLogRow {
  id: string;
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  designation: string;
  department: string;
  logDate: string;
  projectName: string;
  totalAmount: number;
  notes: string | null;
  entries: MovementEntryRow[];
  createdAt: string;
  updatedAt: string;
}

export interface MovementContextResponse {
  employee: {
    id: string;
    employeeNo: string;
    name: string;
    designationId: string | null;
    designation: string;
    departmentId: string | null;
    department: string;
    projectName: string;
  } | null;
  policy: {
    tierName: string;
    allowedModes: string[];
  };
  extraDeviationModes: string[];
  projects: string[];
}

export interface MovementSummaryRow {
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  designation: string;
  department: string;
  projects: string;
  movementDays: number;
  tripCount: number;
  officeVehicleTrips: number;
  totalConveyanceAmount: number;
}

export interface MovementSummaryResponse {
  period: string;
  grandTotal: number;
  rows: MovementSummaryRow[];
}

// ------------------------------------------------------------- payroll
export type PayComponentCategory = 'earning' | 'deduction';
export type PayCalcType = 'fixed' | 'percentage';
export type PercentBase = 'basic' | 'gross';
export type PaymentMethod = 'bank_transfer' | 'cash' | 'cheque' | 'mobile_banking';
export type PayRunStatus = 'draft' | 'under_review' | 'approved' | 'paid' | 'locked';

export interface PayrollSettings {
  id: number;
  monthDivisor: number;
  basicPercent: number;
  houseRentPercent: number;
  medicalPercent: number;
  pfPercent: number;
  beftnTxCode: string;
}

export interface PayComponent {
  id: string;
  code: string;
  name: string;
  category: PayComponentCategory;
  calcType: PayCalcType;
  defaultValue: number;
  percentBase: PercentBase | null;
  isTaxable: boolean;
  isSystem: boolean;
  sortOrder: number;
  isActive: boolean;
  description: string | null;
}

export interface GradeSalaryScale {
  id: string;
  gradeId: string;
  defaultGross: number;
  basicPercent: number;
  houseRentPercent: number;
  medicalPercent: number;
  conveyanceFixed: number;
  pfPercent: number;
  taxPercent: number;
  notes: string | null;
}

export interface GradeSalaryScaleRow {
  grade: Grade;
  scale: GradeSalaryScale | null;
}

export interface SalaryStructureItem {
  id: string;
  componentId: string;
  code: string;
  name: string;
  category: PayComponentCategory;
  calcType: PayCalcType;
  rateOrAmount: number;
  percentBase: PercentBase | null;
  computedAmount: number;
  isTaxable: boolean;
  sortOrder: number;
}

export interface SalaryStructure {
  id: string;
  employeeId: string;
  grossSalary: number;
  basicSalary: number;
  totalAllowances: number;
  totalDeductions: number;
  netSalary: number;
  paymentMethod: PaymentMethod;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  notes: string | null;
  items: SalaryStructureItem[];
}

export interface SalaryStructureEmployeeRow {
  employee: {
    id: string;
    employeeNo: string;
    name: string;
    email: string | null;
    status: EmployeeStatus;
    employmentType: EmploymentType;
    defaultSalary?: number;
    defaultCashAmount?: number;
    defaultIncomeTax?: number;
    pfEnabled?: boolean;
    business: { id: string; code: string; name: string } | null;
    department: { id: string; name: string } | null;
    designation: { id: string; name: string } | null;
    grade: { id: string; code: string; name: string } | null;
  };
  structure: SalaryStructure | null;
}

export interface PayslipItem {
  id?: string;
  componentId: string | null;
  code: string;
  name: string;
  category: PayComponentCategory;
  amount: number;
  isTaxable: boolean;
  isAdjustment?: boolean;
  source?: string;
  note?: string | null;
  sortOrder?: number;
}

export interface Payslip {
  id: string;
  payslipNo: string;
  payRunId: string;
  payRunNo: string;
  employeeId: string;
  snapshot: {
    employeeNo: string;
    name: string;
    email: string | null;
    business: string | null;
    businessCode: string | null;
    department: string | null;
    designation: string | null;
    grade: string | null;
    employmentType: EmploymentType;
    employeeStatus: EmployeeStatus;
    joiningDate: string;
    bankName: string | null;
    bankBranch: string | null;
    bankAccountName: string | null;
    bankAccountMasked: string | null;
  };
  month: string;
  monthLabel: string;
  workingDays: number;
  monthDivisor?: number;
  totalCash?: number;
  totalBank?: number;
  totalPfContribution?: number;
  presentDays: number;
  weekendHolidayDays?: number;
  leaveEnjoyDays?: number;
  payableDays?: number;
  unpaidLeaveDays: number;
  absentDays: number;
  lateDays: number;
  overtimeHours: number;
  conveyanceAmount: number;
  salary?: number;
  splAllowance?: number;
  basicAmount?: number;
  houseRentAmount?: number;
  medicalAmount?: number;
  arrearAmount?: number;
  othersAmount?: number;
  pfEnabled?: boolean;
  pfEmployee?: number;
  pfEmployerContribution?: number;
  loanAdvance?: number;
  incomeTax?: number;
  administrativeDeduction?: number;
  cashAmount?: number;
  bankAmount?: number;
  mobileBill?: number;
  grossEarnings: number;
  totalDeductions: number;
  netPay: number;
  amountInWords: string;
  paymentMethod: PaymentMethod;
  paymentMethodLabel: string;
  paymentDate: string | null;
  payStatus: PayRunStatus;
  payStatusLabel: string;
  isFinalSettlement: boolean;
  flags: string[];
  notes: string | null;
  earnings: PayslipItem[];
  deductions: PayslipItem[];
  items: PayslipItem[];
  createdAt: string;
}

export type PayrollSheetType = 'project_wise' | 'beftn' | 'cash';

export interface PayRun {
  id: string;
  runNo: string;
  month: string;
  businessId: string | null;
  business: { id: string; code: string; name: string } | null;
  departmentId: string | null;
  department: { id: string; name: string } | null;
  status: PayRunStatus;
  paymentDate: string | null;
  workingDays: number;
  monthDivisor?: number;
  totalCash?: number;
  totalBank?: number;
  totalPfContribution?: number;
  includeOnNotice: boolean;
  includeSeparatedSettlement: boolean;
  includeConveyance: boolean;
  conveyanceTaxable: boolean;
  employeeCount: number;
  totalGross: number;
  totalDeductions: number;
  totalNet: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  payslips?: Payslip[];
}

export interface PayrollOverview {
  activeEmployees: number;
  assignedStructures: number;
  componentCount: number;
  monthlyCommittedGross: number;
  monthlyCommittedNet: number;
  pendingRuns: number;
  latestRun: PayRun | null;
}

export interface PayrollImportReport {
  dryRun: boolean;
  total: number;
  valid: number;
  applied: number;
  errors: { row: number; messages: string[] }[];
}
