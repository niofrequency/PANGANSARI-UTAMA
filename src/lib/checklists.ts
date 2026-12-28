// Custom checklists (types.ts ChecklistTemplate): who fills which one,
// tidying a draft (from the editor or the AI assistant) before it's
// saved, and turning a filled checklist into a log.

import { ChecklistItemDef, ChecklistItemKind, ChecklistTemplate, Submission, User, UserRole } from '../types';
import { userCanSeeSite } from './siteScope';

export type ChecklistDept = ChecklistTemplate['department'];

// Roles that can be asked to fill a checklist, per department. Sport &
// Recreation isn't offered yet: its Supervisor reviews in the Inspections
// tab, not the Ops Logs queue custom checklists go through.
export const FILLER_ROLES: Record<ChecklistDept, UserRole[]> = {
  FOOD_SAFETY: ['FOOD_SAFETY_TECHNICIAN', 'FOOD_SAFETY_LEADHAND', 'FOOD_SAFETY_SUPERVISOR'],
  HOUSEKEEPING: ['HOUSEKEEPER', 'HOUSEKEEPING_JANITOR', 'HOUSEKEEPING_LAUNDRY', 'HOUSEKEEPING_LEADHAND', 'HOUSEKEEPING_SUPERVISOR'],
  SPORT_RECREATION: ['SPORT_ATTENDANT', 'SPORT_SUPERVISOR'],
};

// Who may make checklists, and for which departments.
export function checklistDepartmentsFor(role?: UserRole): ChecklistDept[] {
  if (role === 'ADMIN' || role === 'GENERAL_MANAGER') return ['FOOD_SAFETY', 'HOUSEKEEPING'];
  if (role === 'FOOD_SAFETY_MANAGER') return ['FOOD_SAFETY'];
  if (role === 'HOUSEKEEPING_MANAGER') return ['HOUSEKEEPING'];
  return [];
}

export const canMakeChecklists = (role?: UserRole) => checklistDepartmentsFor(role).length > 0;

export const ITEM_KINDS: ChecklistItemKind[] = ['yesno', 'number', 'text', 'photo'];
export const MAX_ITEMS = 60;
const MAX_LABEL = 200;

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const numOrUndef = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === '') return undefined;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
};

let idSeq = 0;
export const newItemId = () => `i${Date.now().toString(36)}${(idSeq++).toString(36)}`;

// One item, cleaned up: known kind, trimmed labels, limits only on number
// items (and min ≤ max). Returns null for an item with no label.
export function cleanItem(raw: Partial<ChecklistItemDef> & Record<string, unknown>): ChecklistItemDef | null {
  const label = clip(raw.label, MAX_LABEL);
  if (!label) return null;
  const kind: ChecklistItemKind = ITEM_KINDS.includes(raw.kind as ChecklistItemKind) ? raw.kind as ChecklistItemKind : 'yesno';
  const item: ChecklistItemDef = { id: clip(raw.id, 40) || newItemId(), label, kind, required: raw.required !== false };
  const labelId = clip(raw.labelId, MAX_LABEL);
  if (labelId) item.labelId = labelId;
  const section = clip(raw.section, 80);
  if (section) item.section = section;
  if (kind === 'number') {
    const unit = clip(raw.unit, 12);
    if (unit) item.unit = unit;
    let min = numOrUndef(raw.min), max = numOrUndef(raw.max);
    if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min];
    if (min !== undefined) item.min = min;
    if (max !== undefined) item.max = max;
  }
  return item;
}

export function cleanItems(raw: unknown): ChecklistItemDef[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ChecklistItemDef[] = [];
  for (const r of raw.slice(0, MAX_ITEMS)) {
    const it = r && typeof r === 'object' ? cleanItem(r as Record<string, unknown>) : null;
    if (!it) continue;
    if (seen.has(it.id)) it.id = newItemId();
    seen.add(it.id);
    out.push(it);
  }
  return out;
}

// What's wrong with a checklist before it can be saved (translation keys).
export function templateProblems(tpl: Pick<ChecklistTemplate, 'title' | 'items' | 'fillerRoles' | 'siteIds'>): string[] {
  const out: string[] = [];
  if (!tpl.title.trim()) out.push('checklists.problem.title');
  if (!tpl.items.length) out.push('checklists.problem.items');
  if (tpl.items.some(i => !i.label.trim())) out.push('checklists.problem.itemLabel');
  if (!tpl.fillerRoles.length) out.push('checklists.problem.roles');
  if (tpl.siteIds !== 'ALL' && !tpl.siteIds.length) out.push('checklists.problem.sites');
  return out;
}

// The active checklists this person is asked to fill.
export function checklistsFor(user: User | null | undefined, templates: ChecklistTemplate[]): ChecklistTemplate[] {
  if (!user) return [];
  return templates.filter(tpl => tpl.active
    && tpl.fillerRoles.includes(user.role)
    && (tpl.siteIds === 'ALL' || tpl.siteIds.some(id => userCanSeeSite(user, id))));
}

// Sites this person can file a checklist at.
export function fillSitesFor(user: User, tpl: ChecklistTemplate, allSiteIds: string[]): string[] {
  const ids = tpl.siteIds === 'ALL' ? allSiteIds : tpl.siteIds;
  return ids.filter(id => userCanSeeSite(user, id));
}

export const itemLabel = (it: ChecklistItemDef, language?: string) => (language === 'id' && it.labelId) || it.label;
export const templateTitle = (tpl: Pick<ChecklistTemplate, 'title' | 'titleId'>, language?: string) => (language === 'id' && tpl.titleId) || tpl.title;

// An answer as stored on the log: yes/no as true/false, "N/A" when it
// doesn't apply, numbers and text as typed.
export type ChecklistAnswer = { value: string | boolean; remarks?: string; photoUrl?: string };

export function isOutOfRange(it: ChecklistItemDef, value: unknown): boolean {
  if (it.kind !== 'number') return false;
  const n = numOrUndef(value);
  if (n === undefined) return false;
  return (it.min !== undefined && n < it.min) || (it.max !== undefined && n > it.max);
}

export function isAnswered(it: ChecklistItemDef, a?: ChecklistAnswer): boolean {
  if (!a) return false;
  if (it.kind === 'photo') return !!a.photoUrl;
  if (it.kind === 'yesno') return a.value === true || a.value === false || a.value === 'N/A';
  if (it.kind === 'number') return numOrUndef(a.value) !== undefined;
  return String(a.value ?? '').trim() !== '';
}

export function missingRequired(items: ChecklistItemDef[], answers: Record<string, ChecklistAnswer>): ChecklistItemDef[] {
  return items.filter(it => it.required && !isAnswered(it, answers[it.id]));
}

// The log's items, its score (share of yes/no items answered "yes", and
// number items within limits) and whether any reading is out of range.
export function checklistResult(items: ChecklistItemDef[], answers: Record<string, ChecklistAnswer>, language?: string) {
  let scored = 0, passed = 0, outOfRange = false;
  const logItems: Submission['items'] = items.map(it => {
    const a = answers[it.id];
    const unit = it.unit ? ` ${it.unit}` : '';
    let answer: string | boolean = '';
    if (a && isAnswered(it, a)) {
      if (it.kind === 'yesno') {
        answer = a.value as string | boolean;
        if (a.value !== 'N/A') { scored++; if (a.value === true) passed++; }
      } else if (it.kind === 'number') {
        const bad = isOutOfRange(it, a.value);
        outOfRange ||= bad;
        scored++; if (!bad) passed++;
        answer = `${String(a.value).trim()}${unit}`;
      } else if (it.kind === 'text') {
        answer = String(a.value).trim();
      }
    }
    const row: Submission['items'][number] = { id: it.id, question: itemLabel(it, language), answer };
    if (a?.remarks?.trim()) row.remarks = a.remarks.trim();
    if (it.kind === 'number' && isOutOfRange(it, a?.value)) row.remarks = [row.remarks, limitText(it)].filter(Boolean).join(' · ');
    if (a?.photoUrl) row.photoUrl = a.photoUrl;
    return row;
  });
  const score = scored ? Math.round((passed / scored) * 100) : undefined;
  return { items: logItems, score, outOfRange };
}

export function limitText(it: ChecklistItemDef): string {
  const u = it.unit ? ` ${it.unit}` : '';
  if (it.min !== undefined && it.max !== undefined) return `${it.min}–${it.max}${u}`;
  if (it.min !== undefined) return `≥ ${it.min}${u}`;
  if (it.max !== undefined) return `≤ ${it.max}${u}`;
  return '';
}

// Answers back out of a saved log, to fix and resend it.
export function answersFromLog(items: ChecklistItemDef[], s: Submission): Record<string, ChecklistAnswer> {
  const out: Record<string, ChecklistAnswer> = {};
  for (const it of items) {
    const row = s.items.find(r => r.id === it.id);
    if (!row) continue;
    let value: string | boolean = typeof row.answer === 'number' ? String(row.answer) : row.answer;
    if (it.kind === 'number' && typeof value === 'string' && it.unit && value.endsWith(` ${it.unit}`)) value = value.slice(0, -it.unit.length - 1);
    const limit = limitText(it);
    let remarks = row.remarks;
    if (remarks && limit) remarks = remarks.split(' · ').filter(r => r !== limit).join(' · ') || undefined;
    out[it.id] = { value, remarks, photoUrl: row.photoUrl };
  }
  return out;
}
