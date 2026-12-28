// Custom checklists (types.ts ChecklistTemplate) — live list + small
// writes, same shape as the other services — and the AI assistant that
// drafts one (functions/src/aiAssistant.ts).

import { collection, doc, setDoc, updateDoc, deleteDoc, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../lib/firebase';
import { ChecklistItemDef, ChecklistTemplate } from '../types';
import { ChecklistDept, cleanItems } from '../lib/checklists';

export function subscribeChecklistTemplates(onChange: (t: ChecklistTemplate[]) => void): () => void {
  if (!db) { onChange([]); return () => {}; }
  return onSnapshot(
    collection(db, 'checklistTemplates'),
    (snap) => onChange(snap.docs.map((d) => ({ ...(d.data() as Omit<ChecklistTemplate, 'id'>), id: d.id }))),
    (err) => console.error('subscribeChecklistTemplates failed:', err)
  );
}

export function newChecklistTemplateId(): string {
  return db ? doc(collection(db, 'checklistTemplates')).id : `ct-${Date.now()}`;
}

// Firestore rejects `undefined` fields, so they're dropped before writing.
const stripUndefined = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

export async function saveChecklistTemplateDoc(tpl: ChecklistTemplate): Promise<void> {
  if (!db) return;
  const { id, ...data } = tpl;
  await setDoc(doc(db, 'checklistTemplates', id), stripUndefined(data));
}

export async function updateChecklistTemplateDoc(id: string, patch: Partial<Omit<ChecklistTemplate, 'id'>>): Promise<void> {
  if (!db) return;
  await updateDoc(doc(db, 'checklistTemplates', id), stripUndefined(patch));
}

export async function deleteChecklistTemplateDoc(id: string): Promise<void> {
  if (!db) return;
  await deleteDoc(doc(db, 'checklistTemplates', id));
}

// ── AI assistant ───────────────────────────────────────────────────────
export interface ChecklistDraft {
  title: string;
  titleId?: string;
  items: ChecklistItemDef[];
  notes?: string;
}

export type DraftResult =
  | { ok: true; draft: ChecklistDraft; demo?: boolean }
  | { ok: false; error: 'not-configured' | 'not-allowed' | 'limit' | 'declined' | 'empty' | 'unavailable' | 'unknown' };

export interface DraftRequest {
  prompt: string;
  department: ChecklistDept;
  // Photo of a paper form to copy, as a JPEG data URL (already shrunk).
  image?: string;
}

export async function draftChecklistWithAI(req: DraftRequest): Promise<DraftResult> {
  if (!functions) return { ok: true, demo: true, draft: demoDraft(req) };
  try {
    const callable = httpsCallable<DraftRequest, ChecklistDraft>(functions, 'draftChecklist', { timeout: 180_000 });
    const res = await callable(req);
    const items = cleanItems(res.data?.items);
    if (!items.length) return { ok: false, error: 'empty' };
    return { ok: true, draft: { ...res.data, items } };
  } catch (err) {
    const e = err as { code?: string; message?: string };
    const code = String(e?.code || '').replace('functions/', '');
    if (code === 'permission-denied') return { ok: false, error: 'not-allowed' };
    if (code === 'resource-exhausted') return { ok: false, error: 'limit' };
    if (code === 'failed-precondition') return { ok: false, error: e.message === 'declined' ? 'declined' : 'not-configured' };
    if (code === 'unavailable' || code === 'deadline-exceeded') return { ok: false, error: 'unavailable' };
    console.error('draftChecklist failed:', err);
    return { ok: false, error: 'unknown' };
  }
}

// Demo mode (no server): a fixed sample, so the screen can be tried out.
function demoDraft(req: DraftRequest): ChecklistDraft {
  const kitchen = req.department === 'FOOD_SAFETY';
  const raw = kitchen ? [
    { label: 'Chiller temperature', labelId: 'Suhu chiller', kind: 'number', unit: '°C', min: 0, max: 5, section: 'Storage' },
    { label: 'Freezer temperature', labelId: 'Suhu freezer', kind: 'number', unit: '°C', max: -18, section: 'Storage' },
    { label: 'Raw and cooked food stored apart', labelId: 'Makanan mentah dan matang disimpan terpisah', kind: 'yesno', section: 'Storage' },
    { label: 'All gas valves turned off', labelId: 'Semua katup gas dimatikan', kind: 'yesno', section: 'Closing' },
    { label: 'Floors swept and mopped', labelId: 'Lantai disapu dan dipel', kind: 'yesno', section: 'Closing' },
    { label: 'Bins emptied and lids closed', labelId: 'Tempat sampah dikosongkan dan ditutup', kind: 'yesno', section: 'Closing' },
    { label: 'Photo of the clean kitchen', labelId: 'Foto dapur yang bersih', kind: 'photo', section: 'Closing' },
    { label: 'Notes for the next shift', labelId: 'Catatan untuk shift berikutnya', kind: 'text', required: false },
  ] : [
    { label: 'Floor clean and dry', labelId: 'Lantai bersih dan kering', kind: 'yesno', section: 'Area' },
    { label: 'Bins emptied', labelId: 'Tempat sampah dikosongkan', kind: 'yesno', section: 'Area' },
    { label: 'Soap and tissue refilled', labelId: 'Sabun dan tisu diisi ulang', kind: 'yesno', section: 'Supplies' },
    { label: 'Photo of the finished area', labelId: 'Foto area yang sudah selesai', kind: 'photo' },
    { label: 'Notes', labelId: 'Catatan', kind: 'text', required: false },
  ];
  return {
    title: kitchen ? 'Kitchen closing checklist' : 'Area cleaning checklist',
    titleId: kitchen ? 'Daftar periksa penutupan dapur' : 'Daftar periksa kebersihan area',
    items: cleanItems(raw),
  };
}
