import { computeMovementTotal, matchTransportRule, normalizeMovementEntry, TransportRuleLike } from './movement.util';

const SEEDED_RULES: TransportRuleLike[] = [
  {
    id: 'r1',
    tierName: 'Director to GM',
    designationKeywords: ['director', 'managing director', 'general manager', 'gm'],
    allowedModes: ['Taxicab', 'Autorickshaw', 'Rickshaw'],
    priority: 10,
    isActive: true,
  },
  {
    id: 'r2',
    tierName: 'DGM to Sr. Manager',
    designationKeywords: ['dgm', 'deputy general manager', 'agm', 'assistant general manager', 'sr. manager', 'senior manager'],
    allowedModes: ['CNG', 'Rickshaw', 'Autorickshaw'],
    priority: 20,
    isActive: true,
  },
  {
    id: 'r3',
    tierName: 'Manager to Asst. Manager',
    designationKeywords: ['manager', 'asst. manager', 'assistant manager', 'deputy manager'],
    allowedModes: ['CNG', 'Rickshaw', 'Autorickshaw'],
    priority: 30,
    isActive: true,
  },
  {
    id: 'r4',
    tierName: 'Sr. Executive to Executive / Sr. Engineer to Project Engineer / Asst. PE',
    designationKeywords: ['sr. executive', 'executive', 'sr. engineer', 'project engineer', 'asst. pe'],
    allowedModes: ['Bus', 'Rickshaw', 'Autorickshaw'],
    priority: 40,
    isActive: true,
  },
  {
    id: 'r5',
    tierName: 'Jr. Executive, Supervisor',
    designationKeywords: ['jr. executive', 'junior executive', 'supervisor'],
    allowedModes: ['Bus', 'Rickshaw', 'Autorickshaw'],
    priority: 50,
    isActive: true,
  },
  {
    id: 'r6',
    tierName: 'Office Assistant, Driver',
    designationKeywords: ['office assistant', 'driver'],
    allowedModes: ['Bus', 'Rickshaw', 'Autorickshaw'],
    priority: 60,
    isActive: true,
  },
];

describe('Movement & Conveyance rules and totals', () => {
  it('matches each designation tier accurately without substring collisions', () => {
    expect(matchTransportRule(null, 'General Manager', SEEDED_RULES).allowedModes).toEqual(['Taxicab', 'Autorickshaw', 'Rickshaw']);
    expect(matchTransportRule(null, 'Deputy General Manager', SEEDED_RULES).tierName).toBe('DGM to Sr. Manager');
    expect(matchTransportRule(null, 'Sr. Manager', SEEDED_RULES).allowedModes).toEqual(['CNG', 'Rickshaw', 'Autorickshaw']);
    expect(matchTransportRule(null, 'Asst. Manager', SEEDED_RULES).tierName).toBe('Manager to Asst. Manager');
    expect(matchTransportRule(null, 'Project Engineer', SEEDED_RULES).allowedModes).toEqual(['Bus', 'Rickshaw', 'Autorickshaw']);
    expect(matchTransportRule(null, 'Jr. Executive', SEEDED_RULES).tierName).toBe('Jr. Executive, Supervisor');
    expect(matchTransportRule(null, 'Office Assistant', SEEDED_RULES).tierName).toBe('Office Assistant, Driver');
  });

  it('forces amount = 0 when officeVehicleUsed is true and sums multi-row trips', () => {
    const officeRow = normalizeMovementEntry({ transportModes: [], officeVehicleUsed: true, amount: 500 });
    expect(officeRow.amount).toBe(0);
    expect(officeRow.transportModes).toEqual(['Office Vehicle']);

    const total = computeMovementTotal([
      { transportModes: ['Bus', 'Rickshaw'], officeVehicleUsed: false, amount: 145.5 },
      { transportModes: ['Taxicab'], officeVehicleUsed: true, amount: 800 },
      { transportModes: ['CNG'], officeVehicleUsed: false, amount: 200 },
    ]);
    expect(total).toBe(345.5);
  });
});
