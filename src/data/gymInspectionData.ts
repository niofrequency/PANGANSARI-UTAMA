// AUTO-GENERATED from the source workbook "Camp_Gym_Inspection_Checklist_1.xlsx"
// (sheet: "Gym Inspection" — the flattened, single-table layout the
// workbook itself uses alongside a longer "Appendix A" version; this is
// the one actually meant to be filled in item-by-item, same role as
// inspectionChecklistData.ts/gembaWalkData.ts for their own source
// workbooks), transcribed verbatim: item text, numbering, and category
// grouping.
//
// English only — unlike the Food Safety Inspection Checklist or GEMBA
// Walk source workbooks, this one has no Indonesian column to transcribe
// from. Rather than invent a translation this app can't verify against a
// real source, items here are English-only; the app's language toggle
// has nothing bilingual to switch between for this one form.
//
// Do not hand-edit item text here — fix it in the source workbook and
// re-transcribe so the two stay in sync.

export interface GymInspectionItem {
  id: string; // unique key, e.g. "gym-7"
  no: number; // the source's own item number, 1-40
  desc: string;
}

export interface GymInspectionCategory {
  key: string; // unique key, e.g. "FACILITY"
  title: string;
  items: GymInspectionItem[];
}

export const GYM_INSPECTION_CATEGORIES: GymInspectionCategory[] = [
  {
    key: 'FACILITY',
    title: 'Facility & Housekeeping',
    items: [
      { id: 'gym-1', no: 1, desc: 'Floors clean and free from debris' },
      { id: 'gym-2', no: 2, desc: 'Walkways and emergency exits unobstructed' },
      { id: 'gym-3', no: 3, desc: 'Walls, ceilings, and mirrors in good condition' },
      { id: 'gym-4', no: 4, desc: 'Waste bins emptied and clean' },
      { id: 'gym-5', no: 5, desc: 'Adequate lighting throughout facility' },
      { id: 'gym-6', no: 6, desc: 'HVAC/ventilation operating properly' },
      { id: 'gym-7', no: 7, desc: 'No water leaks or slip hazards observed' },
    ],
  },
  {
    key: 'EQUIPMENT',
    title: 'Equipment Inspection',
    items: [
      { id: 'gym-8', no: 8, desc: 'Cardio equipment functional' },
      { id: 'gym-9', no: 9, desc: 'Treadmill safety stops operational' },
      { id: 'gym-10', no: 10, desc: 'Ellipticals and bikes functioning correctly' },
      { id: 'gym-11', no: 11, desc: 'Weight machines free of defects' },
      { id: 'gym-12', no: 12, desc: 'Cable systems intact and secure' },
      { id: 'gym-13', no: 13, desc: 'Free weights properly stored' },
      { id: 'gym-14', no: 14, desc: 'Benches stable and undamaged' },
      { id: 'gym-15', no: 15, desc: 'Mats clean and in good condition' },
      { id: 'gym-16', no: 16, desc: 'Damaged equipment tagged OUT OF ORDER' },
      { id: 'gym-17', no: 17, desc: 'Equipment maintenance log up to date' },
    ],
  },
  {
    key: 'CLEANING',
    title: 'Cleaning & Hygiene',
    items: [
      { id: 'gym-18', no: 18, desc: 'Equipment sanitized' },
      { id: 'gym-19', no: 19, desc: 'Sanitizer stations stocked' },
      { id: 'gym-20', no: 20, desc: 'Cleaning supplies available' },
      { id: 'gym-21', no: 21, desc: 'Restrooms cleaned and stocked' },
      { id: 'gym-22', no: 22, desc: 'No offensive odors present' },
    ],
  },
  {
    key: 'SAFETY',
    title: 'Safety & Emergency',
    items: [
      { id: 'gym-23', no: 23, desc: 'Emergency exits clearly marked' },
      { id: 'gym-24', no: 24, desc: 'Exit pathways unobstructed' },
      { id: 'gym-25', no: 25, desc: 'Fire extinguishers accessible and inspected' },
      { id: 'gym-26', no: 26, desc: 'First aid kits available and stocked' },
      { id: 'gym-27', no: 27, desc: 'AED available and functional' },
      { id: 'gym-28', no: 28, desc: 'Emergency contact list posted' },
      { id: 'gym-29', no: 29, desc: 'Safety signage visible and legible' },
      { id: 'gym-30', no: 30, desc: 'Incident log updated and maintained' },
    ],
  },
  {
    key: 'ADMIN',
    title: 'Administration',
    items: [
      { id: 'gym-31', no: 31, desc: 'Daily inspection log completed' },
      { id: 'gym-32', no: 32, desc: 'Cleaning records updated' },
      { id: 'gym-33', no: 33, desc: 'Maintenance records updated' },
      { id: 'gym-34', no: 34, desc: 'Incident reports filed and closed out' },
      { id: 'gym-35', no: 35, desc: 'Staff training records current' },
    ],
  },
  {
    key: 'USER',
    title: 'User Compliance',
    items: [
      { id: 'gym-36', no: 36, desc: 'Users wearing appropriate footwear' },
      { id: 'gym-37', no: 37, desc: 'Users following gym rules' },
      { id: 'gym-38', no: 38, desc: 'Weights re-racked after use' },
      { id: 'gym-39', no: 39, desc: 'No smoking/vaping observed' },
      { id: 'gym-40', no: 40, desc: 'Users cleaning equipment after use' },
    ],
  },
];
