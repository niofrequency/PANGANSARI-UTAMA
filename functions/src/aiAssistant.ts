// AI assistant: drafts a custom checklist (src/components/Checklists)
// from a Manager's description and/or a photo of a paper form, with
// Claude. It only returns a draft — the Manager checks and edits it in the
// app, and nothing reaches staff until they publish it.
//
// Needs the ANTHROPIC_API_KEY secret:
//   firebase functions:secrets:set ANTHROPIC_API_KEY
// Usage is capped per person per day (aiUsage/{uid}_{date}).

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import * as admin from 'firebase-admin';
import Anthropic from '@anthropic-ai/sdk';

const anthropicKey = defineSecret('ANTHROPIC_API_KEY');

const MODEL = 'claude-opus-5-6';
const DRAFTS_PER_DAY = 30;
const MAX_PROMPT = 2000;
const MAX_IMAGE_BYTES = 4_000_000;
const MAX_ITEMS = 60;

const DEPARTMENTS = ['FOOD_SAFETY', 'HOUSEKEEPING'] as const;
type Dept = typeof DEPARTMENTS[number];

// Who may draft, and for which departments (same as the app's
// lib/checklists.ts checklistDepartmentsFor and firestore.rules).
function draftDepartmentsFor(role: string): Dept[] {
  if (role === 'ADMIN' || role === 'GENERAL_MANAGER') return ['FOOD_SAFETY', 'HOUSEKEEPING'];
  if (role === 'FOOD_SAFETY_MANAGER') return ['FOOD_SAFETY'];
  if (role === 'HOUSEKEEPING_MANAGER') return ['HOUSEKEEPING'];
  return [];
}

const SYSTEM_PROMPT = `You draft daily checklists for PSU FieldOps, the field operations app of PT Pangansari Utama, an Indonesian catering and facilities company running kitchens, mess halls, accommodation camps and laundries at remote work sites.

A Manager describes a checklist, or sends a photo of a paper form, and you return a draft that frontline staff fill in on a phone. The Manager checks and edits your draft before anyone uses it.

How to write the checklist:
- Each item is one short, specific thing a worker checks or records, written as a statement ("Chiller at 0-5 °C", "Floor dry, no spills"). No compound items: split "clean and sanitised" checks into separate items only when they are checked separately.
- Choose the item kind: "yesno" for pass/fail checks, "number" for readings (temperature, count, pH, ppm), "text" for free notes, "photo" when evidence is needed. Use photo items sparingly: at most a few per checklist.
- For number items, give the unit and the acceptable limits (min and/or max) when a widely used food-safety or hygiene standard applies, e.g. chiller 0 to 5 °C, freezer at or below -18 °C, hot holding at or above 60 °C, cooking core temperature at or above 75 °C, dishwasher final rinse at or above 82 °C. Leave a limit null when there is no clear standard; never guess one.
- Group items into short sections (e.g. "Storage", "Cooking", "Closing") when that helps; otherwise leave section null.
- Mark an item required unless it is optional by nature (like "Notes").
- Write every title and item in English (label) and Bahasa Indonesia (labelId), as a native speaker on site would say it.
- Keep it practical: usually 5 to 25 items, never more than ${MAX_ITEMS}.
- When copying a paper form from a photo, keep its items and order, and fix obvious spelling. If the photo is unreadable or not a checklist, return what you can and say so in notes.
- Put anything the Manager should double-check (assumed limits, unclear items) in notes, in one or two short sentences. Otherwise notes is null.
- Use only what the Manager asked for and what the department needs. Do not include people's names or invent site names.`;

const nullable = (type: string) => ({ type: [type, 'null'] });
const DRAFT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'titleId', 'items', 'notes'],
  properties: {
    title: { type: 'string' },
    titleId: { type: 'string' },
    notes: nullable('string'),
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['label', 'labelId', 'kind', 'section', 'unit', 'min', 'max', 'required'],
        properties: {
          label: { type: 'string' },
          labelId: { type: 'string' },
          kind: { type: 'string', enum: ['yesno', 'number', 'text', 'photo'] },
          section: nullable('string'),
          unit: nullable('string'),
          min: nullable('number'),
          max: nullable('number'),
          required: { type: 'boolean' },
        },
      },
    },
  },
} as const;

interface DraftItem { label: string; labelId?: string; kind: string; section?: string; unit?: string; min?: number; max?: number; required: boolean }

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

// The model's draft, tidied the same way the app does (lib/checklists.ts).
function cleanDraft(raw: any) {
  const items: (DraftItem & { id: string })[] = [];
  for (const r of Array.isArray(raw?.items) ? raw.items.slice(0, MAX_ITEMS) : []) {
    const label = clip(r?.label, 200);
    if (!label) continue;
    const kind = ['yesno', 'number', 'text', 'photo'].includes(r?.kind) ? r.kind : 'yesno';
    const it: DraftItem & { id: string } = { id: `ai${items.length + 1}`, label, kind, required: r?.required !== false };
    const labelId = clip(r?.labelId, 200); if (labelId) it.labelId = labelId;
    const section = clip(r?.section, 80); if (section) it.section = section;
    if (kind === 'number') {
      const unit = clip(r?.unit, 12); if (unit) it.unit = unit;
      let min = num(r?.min), max = num(r?.max);
      if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min];
      if (min !== undefined) it.min = min;
      if (max !== undefined) it.max = max;
    }
    items.push(it);
  }
  return {
    title: clip(raw?.title, 120) || 'New checklist',
    titleId: clip(raw?.titleId, 120) || undefined,
    notes: clip(raw?.notes, 500) || undefined,
    items,
  };
}

// Counts one draft against today's cap (UTC day). Throws once it's used up.
async function takeDailyAllowance(uid: string) {
  const day = new Date().toISOString().slice(0, 10);
  const ref = admin.firestore().doc(`aiUsage/${uid}_${day}`);
  await admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const used = (snap.exists ? Number(snap.data()?.drafts) : 0) || 0;
    if (used >= DRAFTS_PER_DAY) throw new HttpsError('resource-exhausted', 'Daily limit reached.');
    tx.set(ref, { uid, day, drafts: used + 1, updatedAt: new Date().toISOString() }, { merge: true });
  });
}

export const draftChecklist = onCall(
  { region: 'us-central1', invoker: 'public', cors: true, secrets: [anthropicKey], timeoutSeconds: 180, memory: '512MiB' },
  async (request) => {
    if (!request.auth?.token.email) throw new HttpsError('unauthenticated', 'You must be signed in.');
    const email = String(request.auth.token.email).toLowerCase();
    const profile = (await admin.firestore().doc(`users/${email}`).get()).data();
    const allowed = profile && profile.isActive !== false ? draftDepartmentsFor(String(profile.role)) : [];
    const data = (request.data || {}) as { prompt?: unknown; department?: unknown; image?: unknown };
    const department = String(data.department) as Dept;
    if (!allowed.length || !allowed.includes(department)) {
      throw new HttpsError('permission-denied', 'Not allowed.');
    }
    const prompt = clip(data.prompt, MAX_PROMPT);
    let image: { media_type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string } | null = null;
    if (typeof data.image === 'string' && data.image) {
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(data.image);
      if (!m || m[2].length * 0.75 > MAX_IMAGE_BYTES) throw new HttpsError('invalid-argument', 'Photo not readable.');
      image = { media_type: m[1] as 'image/jpeg', data: m[2] };
    }
    if (!prompt && !image) throw new HttpsError('invalid-argument', 'Describe the checklist or add a photo.');

    let key: string;
    try { key = anthropicKey.value(); } catch { key = ''; }
    if (!key) throw new HttpsError('failed-precondition', 'not-configured');

    await takeDailyAllowance(request.auth.uid);

    const deptName = department === 'FOOD_SAFETY' ? 'Food Safety (kitchens, food storage, cooking, serving, mess halls)' : 'Housekeeping (rooms, toilets, laundry, common areas)';
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    if (image) content.push({ type: 'image', source: { type: 'base64', media_type: image.media_type, data: image.data } });
    content.push({
      type: 'text',
      text: `Department: ${deptName}\n\n${image ? 'The photo shows a paper form to turn into this checklist.\n\n' : ''}Manager's request:\n${prompt || '(none — use the photo)'}`,
    });

    const client = new Anthropic({ apiKey: key });
    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: DRAFT_SCHEMA as unknown as Record<string, unknown> } },
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content }],
      });
    } catch (err) {
      if (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.InternalServerError || err instanceof Anthropic.APIConnectionError) {
        throw new HttpsError('unavailable', 'Assistant busy.');
      }
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
        console.error('draftChecklist: API key rejected', err.status);
        throw new HttpsError('failed-precondition', 'not-configured');
      }
      console.error('draftChecklist: API error', err);
      throw new HttpsError('internal', 'Assistant error.');
    }

    if (response.stop_reason === 'refusal') throw new HttpsError('failed-precondition', 'declined');
    if (response.stop_reason !== 'end_turn') {
      console.error('draftChecklist: no usable output', response.stop_reason);
      throw new HttpsError('unavailable', 'Assistant could not finish.');
    }
    const text = response.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch {
      console.error('draftChecklist: reply was not JSON');
      throw new HttpsError('unavailable', 'Assistant could not finish.');
    }
    const draft = cleanDraft(parsed);
    console.log('draftChecklist', { uid: request.auth.uid, department, items: draft.items.length, photo: !!image, usage: response.usage });
    return draft;
  }
);
