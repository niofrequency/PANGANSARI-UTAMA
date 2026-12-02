import { GymInspectionCategory } from './gymInspectionData';

// Scoring rules for the Camp Gym Inspection Checklist — transcribed
// verbatim from the source workbook's "Compliance Rating" legend (sheet
// "Appendix A — Daily Gym Inspection Checklist") and its "Inspection
// Summary" scoring bands.
//
//   C  = Compliant (full credit)
//   NC = Non-Compliant (no credit)
//   NA = Not Applicable (excluded from scoring entirely)
//
// Simpler than the Food Safety Inspection Checklist's A/B/C/NA four-value
// scale (see inspectionScoring.ts) — this source only ever distinguishes
// compliant from not, no partial-credit tier.
export type GymConformityCode = 'C' | 'NC' | 'NA';

export const GYM_CONFORMITY_WEIGHT: Record<GymConformityCode, number | null> = {
  C: 1,
  NC: 0,
  NA: null, // excluded from scoring
};

export function scoreGymItems(codes: (GymConformityCode | undefined)[]): { scorePct: number; answered: number; scored: number; compliant: number; nonCompliant: number } {
  const answered = codes.filter((c): c is GymConformityCode => c !== undefined).length;
  const scorable = codes.filter((c): c is GymConformityCode => c !== undefined && c !== 'NA');
  const compliant = scorable.filter(c => c === 'C').length;
  const nonCompliant = scorable.filter(c => c === 'NC').length;
  if (scorable.length === 0) return { scorePct: 0, answered, scored: 0, compliant, nonCompliant };
  return { scorePct: (compliant / scorable.length) * 100, answered, scored: scorable.length, compliant, nonCompliant };
}

export interface GymRating {
  status: string;
}

// Verbatim from the source's "Compliance Rating" table (sheet "Appendix
// A"): Score -> Rating.
const GYM_BANDS: { min: number; status: string }[] = [
  { min: 95, status: 'Excellent' },
  { min: 85, status: 'Satisfactory' },
  { min: 70, status: 'Needs Improvement' },
  { min: 0, status: 'Unsatisfactory' },
];

export function getGymRating(scorePct: number): GymRating {
  const band = GYM_BANDS.find(b => scorePct >= b.min) ?? GYM_BANDS[GYM_BANDS.length - 1];
  return { status: band.status };
}

export function countGymTotalItems(categories: GymInspectionCategory[]): number {
  return categories.reduce((sum, c) => sum + c.items.length, 0);
}
