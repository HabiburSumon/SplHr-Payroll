export interface TransportRuleLike {
  id: string;
  tierName: string;
  designationId?: string | null;
  designationKeywords: string[];
  allowedModes: string[];
  priority: number;
  isActive: boolean;
}

export interface EntryCalculationInput {
  transportModes?: string[];
  officeVehicleUsed?: boolean;
  isFixedConveyance?: boolean;
  amount?: number;
}

export const FALLBACK_ALLOWED_MODES = ['Bus', 'Rickshaw', 'Autorickshaw'];
export const EXTRA_DEVIATION_MODES = ['Bike', 'Ride-share', 'CNG', 'Taxicab', 'Other'];

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function hasPhraseMatch(haystackNorm: string, kwNorm: string): boolean {
  if (!kwNorm) return false;
  return ` ${haystackNorm} `.includes(` ${kwNorm} `);
}

/**
 * Matches an employee's designation to the best configured TransportModeRule.
 * 1) Exact `designationId` rule wins first.
 * 2) Otherwise evaluates active rules using longest whole-phrase keyword match (ties broken by lowest priority).
 */
export function matchTransportRule(
  designationId: string | null | undefined,
  designationName: string | null | undefined,
  rules: TransportRuleLike[],
): { tierName: string; allowedModes: string[] } {
  const active = rules.filter((r) => r.isActive).sort((a, b) => a.priority - b.priority);

  if (designationId) {
    const exact = active.find((r) => r.designationId === designationId);
    if (exact) {
      return { tierName: exact.tierName, allowedModes: [...exact.allowedModes] };
    }
  }

  const hay = normalizeToken(designationName ?? '');
  if (hay) {
    let best: { rule: TransportRuleLike; score: number } | null = null;
    for (const r of active) {
      for (const rawKw of r.designationKeywords ?? []) {
        const kw = normalizeToken(rawKw);
        if (hasPhraseMatch(hay, kw)) {
          if (!best || kw.length > best.score || (kw.length === best.score && r.priority < best.rule.priority)) {
            best = { rule: r, score: kw.length };
          }
        }
      }
    }
    if (best) {
      return { tierName: best.rule.tierName, allowedModes: [...best.rule.allowedModes] };
    }
  }

  return { tierName: 'Standard Policy', allowedModes: [...FALLBACK_ALLOWED_MODES] };
}

export function normalizeMovementEntry<T extends EntryCalculationInput>(entry: T): {
  transportModes: string[];
  officeVehicleUsed: boolean;
  isFixedConveyance: boolean;
  amount: number;
} {
  const officeVehicleUsed = !!entry.officeVehicleUsed;
  const isFixedConveyance = !officeVehicleUsed && !!entry.isFixedConveyance;
  const modes = [...new Set((entry.transportModes ?? []).map((m) => m.trim()).filter(Boolean))];
  const transportModes = officeVehicleUsed ? (modes.length ? modes : ['Office Vehicle']) : modes;
  const amount = officeVehicleUsed || isFixedConveyance ? 0 : Math.max(0, round2(Number(entry.amount || 0)));
  return { transportModes, officeVehicleUsed, isFixedConveyance, amount };
}

export function computeMovementTotal(entries: EntryCalculationInput[]): number {
  return round2(entries.reduce((sum, e) => sum + normalizeMovementEntry(e).amount, 0));
}
