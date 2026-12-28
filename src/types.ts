export type UserRole =
  | 'HOUSEKEEPER'
  // Split out of the old single HOUSEKEEPER role: each worker now sees
  // only their own form (the laundry shop's own log, and the toilet
  // cleaning checklist) instead of a 3-way picker. HOUSEKEEPER itself is
  // unchanged — room cleaning (UN.00.65) only.
  | 'HOUSEKEEPING_LAUNDRY'
  | 'HOUSEKEEPING_JANITOR'
  // Leadhand (L/H, Sr. L/H in the HR list) — the team lead between frontline
  // staff and Supervisor. Does the "Checked by" sign-off step, same as a
  // Supervisor, but not inspections, action items or warnings.
  | 'HOUSEKEEPING_LEADHAND'
  | 'HOUSEKEEPING_SUPERVISOR'
  | 'HOUSEKEEPING_MANAGER'
  | 'FOOD_SAFETY_TECHNICIAN'
  | 'FOOD_SAFETY_LEADHAND'
  | 'FOOD_SAFETY_SUPERVISOR'
  | 'FOOD_SAFETY_MANAGER'
  // Site-wide leadership (GM, Deputy GM, HR & GA, COC, SPCS, etc.) that
  // sits above both departments rather than inside one of them — sees
  // both departments' Escalations queues and the Inspections tab, unlike
  // HOUSEKEEPING_MANAGER/FOOD_SAFETY_MANAGER which are each scoped to
  // their own department (see ManagerPortal.tsx).
  | 'GENERAL_MANAGER'
  // Sport & Recreation department (Camp Gym Inspection) — same two-role
  // shape as Housekeeping/Food Safety's frontline+supervisor pair, just
  // without its own Manager role: findings roll up to the General
  // Manager's cross-department Escalations/Inspections view instead (see
  // ManagerPortal.tsx), since this department has no dedicated Manager
  // role of its own yet.
  | 'SPORT_ATTENDANT'
  | 'SPORT_SUPERVISOR'
  | 'ADMIN';

export interface User {
  id: string;
  name: string; // derived display name — always firstName + ' ' + lastName
  firstName: string;
  lastName: string;
  email: string;
  role: UserRole;
  site: string;
  isActive: boolean;
  // Which sites this person can act on — a Supervisor/Manager/GM's
  // review scope (Field Queue, Escalations, Dashboard, Ops Logs), or a
  // frontline worker's set of sites to submit for / scan a job QR at
  // (see hooks/useWorkingSite.ts). Unset (the default) means "just
  // `site` above," same as before this field existed. 'ALL' means every
  // site, the way GENERAL_MANAGER and ADMIN already behaved.
  assignedSites?: string[] | 'ALL';
  // Short login code for the Scan-to-Job flow (StaffIdGate.tsx) — an
  // alternative to email/password for frontline staff scanning a job QR.
  // Unique, uppercase, 3-12 chars [A-Z0-9]. Optional: most office roles
  // never get one, and even FOOD_SAFETY_TECHNICIAN / HOUSEKEEPER accounts
  // only have one once an Admin sets it (see AdminPortal's "Staff ID"
  // action). The matching PIN is never carried on this type — see
  // useAppStore.ts's setStaffIdentity()/loginByStaffCode() and
  // authService.ts for where it's handled (hashed in Firebase mode,
  // demo-only plaintext `pin` field on the raw seed data in mockData.ts).
  staffCode?: string;
  // The bootstrap account nobody else can edit or delete. Set only by the
  // server (functions/src/index.ts), so its email isn't in the app code.
  superAdmin?: boolean;
}

export type SiteKind = 'kitchen' | 'camp' | 'laundry' | 'cleaning' | 'hotel' | 'sport' | 'warehouse' | 'maintenance' | 'library' | 'office' | 'other';

export interface Site {
  id: string;
  name: string;
  location: string;
  // Township area the location belongs to ('68', '72', 'PS', 'KK'…) —
  // used to group long site lists. See SITES in data/mockData.ts.
  area?: string;
  kind?: SiteKind;
}

export type SubmissionStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WARNING';

// Per-section rollup for the Food Safety Inspection Checklist (and any future
// multi-section audit) — lets a detail view show the same category breakdown
// the source workbook's "Score" sheet does, without re-deriving it from 169
// individual items every render.
export interface SubmissionSectionScore {
  key: string;
  titleId: string;
  titleEn: string;
  scorePct: number; // 0-100
}

// One staff member's row on the Daily Food Handler Assessment Checklist —
// the source is a per-shift roster (up to 22 rows in the template), not a
// single-subject audit like the other two checklists, so it doesn't fit
// Submission.items the way they do; it's carried on meta.roster instead.
// `readyToWork` is computed by this app (GOOD on every one of the 19
// criteria) rather than taken from a source formula — the source's
// "Ready to Work" column is filled in by hand, with no formula behind it.
export interface DailyFoodHandlerRosterEntry {
  no: number;
  name: string;
  position: string;
  marks: Record<string, string>; // keyed by DailyFoodHandlerCriterion.id — free text as typed (e.g. "v" / "x"), see isGoodMark()
  readyToWork: boolean;
  remark?: string;
}

// Additional operations logs (PSU_Additional_Ops_Forms_PRD.md) — UN.00.65
// room cleaning, GEMBA, FSI, and DFH already existed and are not part of
// this set. Each has its own catalog file under src/data/ and its own
// fill form under src/components/OpsLogs/.
//
// UF.10000 (Temperature Control) and UN.00.51 (Dishwashing Temp) were
// removed from every worker-facing portal for a while, then restored per
// PSU_Paper_Speed_Forms_PRD.md — the paper sheets are still in live use.
export type OpsLogType =
  | 'TEMP_CONTROL'       // UF.10000 — chiller/freezer/dry, 5 daily slots, one submission per asset per day
  | 'DISHWASH_TEMP'      // UN.00.51 — cuci + bilas, 3 daily rounds, one submission per location per day
  | 'MESS_HALL_HYGIENE'  // UWL10001 — area checklist, B/R marks
  | 'COOKING_SERVICE'    // UF.09001 — cook + install time/temp per meal
  | 'HOT_PACKED_MEAL'    // UF.09000 — pack + cook/hold/pack windows
  | 'THAWING'            // UN.00.43 — method + product batches
  | 'STAFF_READY'        // Persiapan Diri Karyawan — shift roster
  | 'LAUNDRY_SHOP'       // Laundryshop daily list — room x garment counts
  | 'RESTROOM';          // UN.00.45 — toilet cleaning, 3 daily slots

export interface Submission {
  id: string;
  userId: string;
  userName: string;
  role: UserRole;
  siteId: string;
  siteName: string;
  timestamp: string;
  type: 'HOUSEKEEPING' | 'FOOD_SAFETY' | 'FOOD_SAFETY_INSPECTION' | 'GEMBA_WALK' | 'DAILY_FOOD_HANDLER' | 'GYM_INSPECTION' | OpsLogType | 'CUSTOM_CHECKLIST';
  status: SubmissionStatus;
  items: {
    id: string;
    question: string;
    answer: string | boolean | number;
    photoUrl?: string;
    remarks?: string; // free-text finding/remark tied to this one item
    // GEMBA_WALK only — the source form gives each item its own separate
    // "corrective action" and "comment" columns alongside the observation
    // (carried in `remarks` above).
    correctiveAction?: string;
    comment?: string;
    // Non-conformity assignment (GEMBA_WALK 'Not Conform' / FOOD_SAFETY_
    // INSPECTION 'C' items only) — who's responsible for the corrective
    // action above and by when. When both are filled at submit time,
    // InspectionsTab.tsx also spawns a real CorrectiveAction record (see
    // useAppStore.ts's addCorrectiveAction) so the assignee actually sees
    // it as a tracked, closeable task — not just descriptive text nobody
    // owns.
    assignedToId?: string;
    assignedToName?: string;
    dueDate?: string; // ISO date (yyyy-mm-dd), same convention as CorrectiveAction.dueDate
  }[];
  notes?: string;
  rejectionReason?: string;
  score?: number;
  // Soft delete (see deleteSubmission in useAppStore.ts) — the filer
  // removing their own entry never actually erases the record. `status`
  // is left exactly as it was (APPROVED stays APPROVED) so this still
  // reads as real audit history if anyone ever needs to reconstruct it;
  // every normal screen just filters deletedAt-set entries out of what
  // it shows.
  deletedAt?: string;
  deletedBy?: { userId: string; name: string };
  // Set true by resubmitAfterRejection (useAppStore.ts) whenever the
  // submission being edited was already APPROVED — as opposed to a
  // normal fix-after-rejection, which doesn't need calling out since a
  // PENDING/REJECTED item already reads as "not done yet." A reviewer
  // who already stamped this once has no other way to know the content
  // underneath their approval just changed; this is what lets the queue
  // show "Edited after approval" instead of a plain "Pending." Cleared
  // back to false the moment it's fully re-approved (addSignoffStamp).
  wasApprovedBeforeEdit?: boolean;
  // Structured header + scoring info for audit-style submissions
  // (FOOD_SAFETY_INSPECTION, GEMBA_WALK). Optional so existing HOUSEKEEPING /
  // FOOD_SAFETY submissions are unaffected.
  meta?: {
    areaAudited?: string;
    areaOwner?: string;
    inspectorName?: string;
    category?: 'A' | 'B' | 'C' | 'D';
    categoryStatus?: string;
    sectionScores?: SubmissionSectionScore[];
    // GEMBA_WALK only
    project?: string;
    unit?: string;
    evaluationCounts?: { conform: number; notConform: number; nonObserved: number; na: number };
    threeInARowNotes?: { positives?: string; improvements?: string };
    // DAILY_FOOD_HANDLER only
    roster?: DailyFoodHandlerRosterEntry[];
    checkedBy?: string; // "Checked by, (SPV)" in the source
    acknowledgedBy?: string; // "Acknowledge by, (Area Owner)"
    verifiedBy?: string; // "Verified by, (HSSE Representative)"
    // Scan-to-Job (deepLink.ts / StaffIdGate.tsx) — set when this
    // submission was reached via a job QR rather than the normal tab
    // navigation. qrAction mirrors the `a=` deep-link param.
    source?: 'qr';
    qrAction?: 'fridge' | 'core' | 'clean' | 'wellness' | 'room';
    // HOUSEKEEPING (UN.00.65 room-cleaning checklist) only
    barak?: string;
    roomId?: string;
    qrRoomId?: string;
    // One proof photo for the whole submission, not per section.
    photoUrl?: string;
    // The structured per-item state behind the formatted `items` above —
    // `items[].remarks` stores the reason as translated display text, not
    // the raw code, so it can't be read back reliably (especially across
    // a language switch). This is what HousekeeperPortal actually reads
    // when reopening a REJECTED submission to fix and resubmit (see
    // resubmitAfterRejection in useAppStore.ts).
    checklistState?: Record<string, { checked: boolean; reason?: 'occupied' | 'no_linen' | 'broken' }>;

    // Paper document number this submission corresponds to — shown on the
    // read-only header chip (site / department / form id / user / staff
    // code) every ops-log fill screen shows instead of handwriting lokasi
    // and ID. 'UN.00.65' kept for the room-cleaning checklist above.
    formId?: 'UN.00.65' | 'UF.10000' | 'UN.00.51' | 'UWL10001' | 'UF.09001' | 'UF.09000' | 'UN.00.43' | 'STAFF_READY' | 'UN.00-LAUNDRY' | 'UN.00.45';

    // Named sign-off chain (PRD section 6) — logged-in user + timestamp,
    // not a signature canvas. Which of these four a given OpsLogType uses,
    // and which one is the *last* required stamp (the one that flips
    // status to APPROVED), is defined per-type in
    // src/data/opsLogsCatalog.ts's SIGNOFF_CHAINS — not every form uses
    // all four slots.
    signoff?: {
      draftedBy?: { userId: string; name: string; staffCode?: string; at: string; role?: UserRole; signature?: string };
      // `role` = the stamper's role at the time (shown on the paper stamp).
      // `signature` = optional e-signature (small PNG data URL) drawn when stamping.
      checkedBy?: { userId: string; name: string; at: string; role?: UserRole; signature?: string };
      approvedBy?: { userId: string; name: string; at: string; role?: UserRole; signature?: string };
      verifiedBy?: { userId: string; name: string; at: string; role?: UserRole; signature?: string };
    };

    // Chain of command: a Supervisor or higher sent this log back for
    // correction (any status, see lib/submissionAuthority.ts). Its sign-off
    // stamps were cleared at that moment, so once fixed it climbs the whole
    // chain again. Kept after the fix as a record of what happened.
    returned?: {
      userId: string; name: string; role: string; at: string; note: string; fromStatus: string;
      // Who has to fix it. Unset / 'filer' = the person who filled it in
      // (status REJECTED). 'reviewer' = someone lower in the chain who had
      // stamped it (e.g. the Supervisor) — status goes back to PENDING at
      // their step (toStep); they fix it and send it back up (resolved).
      to?: 'filer' | 'reviewer';
      toStep?: 'checkedBy' | 'approvedBy' | 'verifiedBy';
      toUserId?: string;
      toName?: string;
      toRole?: string;
      resolved?: { userId: string; name: string; at: string; note: string };
    };
    // Set by the filer when they send a returned log back up ("Fixed").
    fixNote?: string;
    // Append-only activity history: submitted / edited / stamped / sent
    // back / fixed — see lib/logLifecycle.ts.
    history?: import('./lib/logLifecycle').LogEvent[];

    // RESTROOM (UN.00.45) — its 3 daily slots
    // CUSTOM_CHECKLIST: which manager-made checklist this was filled from
    // (ChecklistTemplate), copied at fill time so the log still reads
    // right if the checklist is later changed or removed.
    checklist?: { templateId: string; title: string; titleId?: string; department: 'HOUSEKEEPING' | 'FOOD_SAFETY' | 'SPORT_RECREATION' };
    slot?: '08' | '11' | '16';
    // COOKING_SERVICE / HOT_PACKED_MEAL / THAWING — true if any reading on
    // this submission breached its paper limit; still saves either way.
    outOfRange?: boolean;

    // Standing-sheet Pattern A forms (TEMP_CONTROL, DISHWASH_TEMP —
    // PSU_Paper_Speed_Forms_PRD.md) — one submission per asset/location
    // per calendar DAY, 'YYYY-MM-DD'. A desktop month grid is built by
    // querying every submission for the same asset whose `date` falls in
    // the month being viewed, rather than one submission per month —
    // simpler, and it reuses every existing addSubmission/
    // resubmitAfterRejection/signoff-chain assumption unchanged. Also
    // reusable by any future Pattern A form that wants the same shape.
    date?: string;
    // TEMP_CONTROL (UF.10000) / DISHWASH_TEMP (UN.00.51) — which
    // cabinet/machine this day's readings are for.
    assetId?: string;
    assetName?: string;
    storeKind?: 'dry' | 'freezer' | 'chiller'; // TEMP_CONTROL only
    // TEMP_CONTROL (UF.10000) — one entry per filled daily slot (08/12/
    // 16/20/24). `by`/`at` are this slot's paraf — the filer's name and
    // timestamp, written automatically on save, never a signature
    // canvas. Kept separate from meta.signoff, which is the day's
    // supervisor review chain, not the filer's own paraf.
    tempReadings?: Record<string, { temp: string; at: string; by: string }>;
    // DISHWASH_TEMP (UN.00.51) — one entry per filled daily round (07/
    // 12/18), same `by`/`at` paraf convention as tempReadings above.
    dishwashReadings?: Record<string, { cuci: string; bilas: string; at: string; by: string }>;
    // TEMP_CONTROL / DISHWASH_TEMP — free-text notes for the day.
    dayRemarks?: string;

    // MESS_HALL_HYGIENE (UWL10001)
    areaKey?: string;

    // RESTROOM (UN.00.45)
    section?: string;

    // COOKING_SERVICE (UF.09001) / HOT_PACKED_MEAL (UF.09000)
    mealPeriods?: string[]; // which of breakfast/lunch/dinner/supper were actually cooked that day
    packType?: string; // HOT_PACKED_MEAL only

    // The raw per-cell readings behind the formatted `items` — what the
    // paper-replica print sheets (components/OpsLogs/print/) read to fill
    // the paper's separate Time / °C / Packing columns. Older submissions
    // without these fall back to parsing `items`.
    cookingRows?: Record<string, Record<string, { cookTime: string; cookTemp: string; installTime: string; installTemp: string; installCode: string; recipe: string }>>;
    hotPackRows?: Record<string, Record<string, { cookTime: string; cookTemp: string; holdTime: string; holdTemp: string; packStart: string; packFinish: string; packOk: boolean | null }>>;
    thawRows?: { id: string; category: string; qty: string; startTime: string; endTime: string; endTempC: string; usedFor: string[] }[];
    staffReadyRows?: { id: string; name: string; gender?: string; position: string; marks: Record<string, string>; fhCardValid: boolean; bodyTempC: string; remark?: string }[];

    // THAWING (UN.00.43)
    thawMethod?: '1' | '2' | '3' | '4';

    // STAFF_READY (Persiapan Diri Karyawan) / GYM_INSPECTION — the latter's
    // source paper form has the exact same "Shift: [] Day [] Night" line,
    // same two values, so it reuses this field rather than adding a
    // duplicate.
    shift?: 'day' | 'night';

    // LAUNDRY_SHOP (Laundryshop daily list)
    laundryDate?: string;
    // The structured per-room input behind the formatted `items` above —
    // `items` is display-only (a formatted summary string per room), so
    // this is what LaundryShopForm actually reads back when reopening a
    // REJECTED submission to fix and resubmit (see resubmitAfterRejection
    // in useAppStore.ts) — without it, editing would mean retyping every
    // room's counts from scratch.
    laundryRows?: { id: string; roomNumber: string; counts: Record<string, string>; keterangan: string }[];
  };
}

export interface TrainingModule {
  id: string;
  title: string;
  description: string;
  type: 'VIDEO' | 'PDF' | 'SLIDES';
  completedBy: string[]; // User IDs
}

export interface Warning {
  id: string;
  technicianId: string;
  technicianName: string;
  supervisorId: string;
  reason: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  timestamp: string;
}

// "Something's broken" reports — a free-form note a frontline worker can
// raise any time, outside of any checklist, when they spot a finding worth
// a supervisor knowing about (a leaking pipe, a broken lock, anything that
// isn't a pass/fail checklist item). Distinct from Submission: it's not
// graded, it's tracked to a fix. Housekeeper/Janitor/Laundry reports go to
// the Housekeeping Supervisor at their site; Food Safety Technician
// reports go to the Food Safety Supervisor — same site+department scoping
// as their regular submissions (see lib/siteScope.ts).
export type FieldReportStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

// Corrective Actions — a lightweight CAPA-style tracker: a Supervisor,
// Manager, or GM raises one (comment on what's wrong + the action to
// take), assigns it to anyone in their own site/department scope
// (including frontline staff, not just other reviewers), with a due
// date. Deliberately its own collection rather than a mode of
// FieldReport: a field report is "something I noticed," a corrective
// action is "something someone else has to go do by a date" — different
// shape (assignedTo/dueDate have no equivalent on FieldReport) and a
// two-step closure FieldReport's flat OPEN->ACKNOWLEDGED->RESOLVED
// doesn't have.
//
// Closure is two-step by design: the ASSIGNEE marking it "done" isn't
// enough to close it — the person who assigned it (createdBy, who is
// always the verifier) has to check the completion note and either
// verify (closing it) or reject it back to OPEN with a note of their own
// if the work isn't actually done, same reopen-for-another-try shape as
// a rejected Submission.
//
// No push/email/SMS exists anywhere in this app (see App.tsx/Layout.tsx
// — there's no messaging infrastructure at all), so an overdue action can
// only ever be a visual flag wherever it's listed, never a notification.
export type CorrectiveActionStatus = 'OPEN' | 'DONE' | 'VERIFIED';

export interface CorrectiveAction {
  id: string;
  comment: string; // what's wrong
  action: string; // what to do about it
  assignedToId: string;
  assignedToName: string;
  createdById: string;
  createdByName: string;
  // The assignee's site/department at creation time — same purpose as
  // FieldReport.siteId/department: lets the Admin Portal's Activity tab
  // scope-filter this collection the same way it does submissions/
  // warnings/field reports, without re-deriving it from a live user
  // lookup every render.
  siteId: string;
  siteName: string;
  department: 'HOUSEKEEPING' | 'FOOD_SAFETY' | 'SPORT_RECREATION';
  createdAt: string;
  dueDate: string; // ISO date (yyyy-mm-dd) — no time-of-day, matches how due dates are actually set (a day, not a moment)
  status: CorrectiveActionStatus;
  // Optional link back to whatever prompted this action — a Gemba Walk
  // finding, a submission, or a field report. No enforced shape beyond
  // "some record, somewhere" since which collection sourceId points into
  // depends on sourceType; nothing currently deep-links off of this, it's
  // just provenance.
  sourceType?: 'SUBMISSION' | 'FIELD_REPORT';
  sourceId?: string;
  // Step 1: the assignee marks it done.
  completedAt?: string;
  completionNote?: string;
  // Step 2: the creator (verifier) either closes it...
  verifiedAt?: string;
  // ...or sends it back to OPEN with a reason — same record, so the
  // assignee still sees their own completionNote/completedAt from the
  // attempt that got rejected, right alongside why it wasn't accepted.
  reopenedAt?: string;
  reopenedNote?: string;
}

// In-app chat (components/Chat/ChatTab.tsx) — one doc per message, two
// participants. Who may message whom is lib/chatPolicy.ts (mirrored in
// firestore.rules' canChat()).
export interface ChatMessage {
  id: string;
  conversationId: string; // the two uids, sorted, joined by '__'
  participants: [string, string];
  fromId: string;
  fromName: string;
  fromEmail: string;
  toId: string;
  toName: string;
  toEmail: string;
  text: string;
  createdAt: string; // ISO
  read: boolean; // set by the recipient
  editedAt?: string; // set when the sender edits the text
  deleted?: boolean; // "delete for everyone" by the sender — text is blanked
  deletedAt?: string;
  hiddenFor?: string[]; // uids who cleared / deleted this message for themselves only
}

export interface FieldReport {
  id: string;
  userId: string;
  userName: string;
  role: UserRole;
  siteId: string;
  siteName: string;
  department: 'HOUSEKEEPING' | 'FOOD_SAFETY' | 'SPORT_RECREATION';
  timestamp: string;
  message: string;
  photoUrl?: string;
  status: FieldReportStatus;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  // Required once RESOLVED — what was actually done about it. Shown back
  // to whoever filed the report so "it's fixed" isn't just a status flip
  // with no explanation.
  resolutionNote?: string;
}

// Missed-check alerts (functions/src/missedChecks.ts). A schedule says
// "this form, at this site (optionally this asset / restroom section), is
// due at these times"; the server checks it every 30 minutes and writes a
// MissedCheck for any slot that's past due + grace with nothing filed.
// `slots` are the form's own slot keys for slotted forms ('08', '12', …,
// '24' = end of day) or 'HH:MM' due times for once-or-more-a-day forms.
export interface CheckSchedule {
  id: string;
  siteId: string;
  siteName: string;
  type: Submission['type'];
  department: 'HOUSEKEEPING' | 'FOOD_SAFETY';
  label: string;
  assetId?: string;
  section?: string;
  slots: string[];
  graceMinutes: number;
  days?: number[]; // 0 = Sunday … 6 = Saturday; empty = every day
  active: boolean;
  createdAt: string;
  createdBy?: string;
}

export interface MissedCheck {
  id: string;
  scheduleId: string;
  siteId: string;
  siteName: string;
  department: 'HOUSEKEEPING' | 'FOOD_SAFETY';
  type: Submission['type'];
  label: string;
  slot: string;
  date: string;      // local 'YYYY-MM-DD'
  dueAt: string;     // ISO
  detectedAt: string;
  resolvedAt?: string; // set if it was filled in late
}

// ── Custom checklists ────────────────────────────────────────────────
// Made by Managers / GM / Admin in the Checklists tab (by hand, or drafted
// by the AI assistant and then checked), filled by the roles it names at
// the sites it names. Each fill is a Submission of type CUSTOM_CHECKLIST
// that goes through the same Checked by → Approved by chain as other logs.
export type ChecklistItemKind = 'yesno' | 'number' | 'text' | 'photo';

export interface ChecklistItemDef {
  id: string;
  label: string;      // English
  labelId?: string;   // Bahasa Indonesia
  kind: ChecklistItemKind;
  section?: string;
  unit?: string;      // number items, e.g. "°C"
  min?: number;       // number items: lowest acceptable value
  max?: number;       // number items: highest acceptable value
  required: boolean;
}

export interface ChecklistTemplate {
  id: string;
  title: string;
  titleId?: string;
  department: 'HOUSEKEEPING' | 'FOOD_SAFETY' | 'SPORT_RECREATION';
  fillerRoles: UserRole[];
  siteIds: string[] | 'ALL';
  items: ChecklistItemDef[];
  active: boolean;
  aiDrafted?: boolean;
  createdAt: string;
  createdBy: string;
  createdByName: string;
  updatedAt?: string;
}
