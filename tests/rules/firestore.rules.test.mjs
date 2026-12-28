// Security-rule tests for firestore.rules, run against the Firestore
// emulator:  npm run test:rules
// Each test pins down one thing the rules must keep true — mostly "this
// person must NOT be able to do that". If a rules change breaks one, CI
// fails before the change can be deployed.

import { readFileSync } from 'node:fs';
import { test, before, after, beforeEach } from 'node:test';
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, addDoc, collection, getDocs, serverTimestamp, Timestamp,
} from 'firebase/firestore';

const SUPER = 'mpigome44@gmail.com';
let env;

const people = {
  superAdmin: { uid: 'u-super', email: SUPER, role: 'ADMIN', site: 'site-a' },
  admin: { uid: 'u-admin', email: 'admin@psu.test', role: 'ADMIN', site: 'site-a' },
  fsManager: { uid: 'u-fsm', email: 'fsm@psu.test', role: 'FOOD_SAFETY_MANAGER', site: 'site-a' },
  fsSupervisor: { uid: 'u-fss', email: 'fss@psu.test', role: 'FOOD_SAFETY_SUPERVISOR', site: 'site-a' },
  fsSupervisorB: { uid: 'u-fssb', email: 'fssb@psu.test', role: 'FOOD_SAFETY_SUPERVISOR', site: 'site-b' },
  tech: { uid: 'u-tech', email: 'tech@psu.test', role: 'FOOD_SAFETY_TECHNICIAN', site: 'site-a' },
  tech2: { uid: 'u-tech2', email: 'tech2@psu.test', role: 'FOOD_SAFETY_TECHNICIAN', site: 'site-a' },
  housekeeper: { uid: 'u-hk', email: 'hk@psu.test', role: 'HOUSEKEEPER', site: 'site-a' },
  sportAtt: { uid: 'u-spa', email: 'spa@psu.test', role: 'SPORT_ATTENDANT', site: 'site-a' },
  sportAtt2: { uid: 'u-spa2', email: 'spa2@psu.test', role: 'SPORT_ATTENDANT', site: 'site-a' },
  sportSup: { uid: 'u-sps', email: 'sps@psu.test', role: 'SPORT_SUPERVISOR', site: 'site-a' },
};

const as = (p) => env.authenticatedContext(p.uid, { email: p.email }).firestore();
const anon = () => env.unauthenticatedContext().firestore();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-psu-rules',
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') },
  });
});

after(async () => { await env?.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const p of Object.values(people)) {
      await setDoc(doc(db, 'users', p.email), { name: p.uid, email: p.email, uid: p.uid, role: p.role, site: p.site, isActive: true });
    }
    await setDoc(doc(db, 'submissions', 'sub-pending'), {
      userId: people.tech.uid, userName: 'tech', role: 'FOOD_SAFETY_TECHNICIAN', siteId: 'site-a', siteName: 'A',
      timestamp: '2026-11-01T00:00:00.000Z', type: 'TEMP_CONTROL', status: 'PENDING', items: [], meta: {},
    });
    await setDoc(doc(db, 'correctiveActions', 'ca-1'), {
      createdById: people.fsSupervisor.uid, assignedToId: people.tech.uid, status: 'OPEN', title: 'Fix seal',
    });
    await setDoc(doc(db, 'missedChecks', 'm-1'), { siteId: 'site-a', date: '2026-11-01', label: 'x' });
    await setDoc(doc(db, 'pushTokens', 'tok-1'), { uid: people.tech.uid, email: people.tech.email });
  });
});

// ── users ──────────────────────────────────────────────────────────
test('signed-out visitors cannot read profiles or Staff IDs at all', async () => {
  await assertFails(getDoc(doc(anon(), 'users', people.tech.email)));
  await assertFails(getDocs(collection(anon(), 'users')));
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'staffCodes', 'T1'), { email: people.tech.email }));
  await assertFails(getDoc(doc(anon(), 'staffCodes', 'T1')));
  await assertSucceeds(getDoc(doc(as(people.tech), 'staffCodes', 'T1')));
});

test('self-signup only creates an inactive, pending frontline profile', async () => {
  const newbie = { uid: 'u-new', email: 'new@psu.test' };
  const base = { email: newbie.email, uid: newbie.uid, name: 'New', role: 'FOOD_SAFETY_TECHNICIAN', site: 'site-1', isActive: false, pendingApproval: true };
  const ref = () => doc(as(newbie), 'users', newbie.email);
  await assertFails(setDoc(ref(), { ...base, role: 'ADMIN' }));
  await assertFails(setDoc(ref(), { ...base, role: 'FOOD_SAFETY_MANAGER' }));
  await assertFails(setDoc(ref(), { ...base, isActive: true }));
  await assertFails(setDoc(ref(), { ...base, site: 'site-a' }));
  await assertFails(setDoc(ref(), { ...base, assignedSites: 'ALL' }));
  await assertSucceeds(setDoc(ref(), base));
  // Waiting for approval: can see their own profile, nothing else, and
  // can't switch themselves on.
  await assertSucceeds(getDoc(ref()));
  await assertFails(getDoc(doc(as(newbie), 'users', people.tech.email)));
  await assertFails(getDocs(collection(as(newbie), 'users')));
  await assertFails(getDoc(doc(as(newbie), 'submissions', 'sub-pending')));
  await assertFails(getDoc(doc(as(newbie), 'missedChecks', 'm-1')));
  await assertFails(updateDoc(ref(), { isActive: true }));
  await assertFails(setDoc(doc(as(newbie), 'submissions', 'sub-new'), {
    userId: newbie.uid, status: 'PENDING', type: 'TEMP_CONTROL', siteId: 'site-a', items: [], meta: {},
  }));
});

test('a signed-in account with no profile, or a deactivated one, reads nothing', async () => {
  const stranger = { uid: 'u-x', email: 'x@elsewhere.test' };
  await assertFails(getDoc(doc(as(stranger), 'submissions', 'sub-pending')));
  await assertFails(getDocs(collection(as(stranger), 'users')));
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'users', people.tech2.email), { isActive: false }));
  await assertFails(getDoc(doc(as(people.tech2), 'submissions', 'sub-pending')));
  await assertSucceeds(getDoc(doc(as(people.tech), 'submissions', 'sub-pending')));
});

test('nobody can change their own role', async () => {
  await assertFails(updateDoc(doc(as(people.tech), 'users', people.tech.email), { role: 'ADMIN' }));
  await assertFails(updateDoc(doc(as(people.fsSupervisor), 'users', people.fsSupervisor.email), { role: 'FOOD_SAFETY_MANAGER' }));
});

test('a manager can edit staff, but cannot touch or create ADMIN accounts', async () => {
  const m = as(people.fsManager);
  await assertSucceeds(updateDoc(doc(m, 'users', people.tech.email), { site: 'site-b' }));
  await assertFails(updateDoc(doc(m, 'users', people.tech.email), { role: 'ADMIN' }));
  await assertFails(updateDoc(doc(m, 'users', people.admin.email), { site: 'site-b' }));
  await assertFails(deleteDoc(doc(m, 'users', people.admin.email)));
  await assertFails(setDoc(doc(m, 'users', 'x@psu.test'), { email: 'x@psu.test', role: 'ADMIN', isActive: true }));
});

test('only the super-admin can edit the super-admin account; nobody can delete it', async () => {
  await assertFails(updateDoc(doc(as(people.admin), 'users', SUPER), { role: 'HOUSEKEEPER' }));
  await assertFails(deleteDoc(doc(as(people.admin), 'users', SUPER)));
  await assertSucceeds(updateDoc(doc(as(people.superAdmin), 'users', SUPER), { site: 'site-b' }));
});

test('supervisors and frontline cannot create accounts or staff codes', async () => {
  await assertFails(setDoc(doc(as(people.fsSupervisor), 'users', 'y@psu.test'), { email: 'y@psu.test', role: 'HOUSEKEEPER', isActive: true }));
  await assertFails(setDoc(doc(as(people.tech), 'staffCodes', '9999'), { email: people.tech.email }));
});

// ── submissions ────────────────────────────────────────────────────
test('a submission must be filed as yourself and start PENDING', async () => {
  const db = as(people.tech);
  const ok = { userId: people.tech.uid, role: 'FOOD_SAFETY_TECHNICIAN', status: 'PENDING', type: 'TEMP_CONTROL', siteId: 'site-a', items: [] };
  await assertSucceeds(addDoc(collection(db, 'submissions'), ok));
  await assertFails(addDoc(collection(db, 'submissions'), { ...ok, status: 'APPROVED' }));
  await assertFails(addDoc(collection(db, 'submissions'), { ...ok, userId: people.tech2.uid }));
  await assertFails(addDoc(collection(anon(), 'submissions'), ok));
});

test('a new log carries your own role and a site you work at', async () => {
  const ok = { userId: people.housekeeper.uid, role: 'HOUSEKEEPER', status: 'PENDING', type: 'RESTROOM', siteId: 'site-a', items: [] };
  const db = as(people.housekeeper);
  await assertSucceeds(addDoc(collection(db, 'submissions'), ok));
  await assertFails(addDoc(collection(db, 'submissions'), { ...ok, role: 'HOUSEKEEPING_MANAGER' }));
  await assertFails(addDoc(collection(db, 'submissions'), { ...ok, siteId: 'site-b' }));
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'users', people.housekeeper.email), { assignedSites: ['site-a', 'site-b'] }));
  await assertSucceeds(addDoc(collection(db, 'submissions'), { ...ok, siteId: 'site-b' }));
  // Managers cover every site.
  await assertSucceeds(addDoc(collection(as(people.fsManager), 'submissions'), { ...ok, userId: people.fsManager.uid, role: 'FOOD_SAFETY_MANAGER', siteId: 'site-z' }));
});

test('only the bootstrap account can carry the superAdmin flag', async () => {
  await assertFails(updateDoc(doc(as(people.admin), 'users', people.admin.email), { superAdmin: true }));
  await assertFails(updateDoc(doc(as(people.fsManager), 'users', people.tech.email), { superAdmin: true }));
  await assertSucceeds(updateDoc(doc(as(people.superAdmin), 'users', SUPER), { superAdmin: true }));
  await assertSucceeds(updateDoc(doc(as(people.admin), 'users', people.tech.email), { site: 'site-b' }));
});

test('a deactivated Admin has no Admin powers', async () => {
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'users', people.admin.email), { isActive: false }));
  await assertFails(updateDoc(doc(as(people.admin), 'users', people.tech.email), { role: 'FOOD_SAFETY_MANAGER' }));
  await assertFails(setDoc(doc(as(people.admin), 'staffCodes', 'A1'), { email: people.tech.email }));
});

test('a manager cannot point a Staff ID at another manager, the GM or an Admin', async () => {
  const m = as(people.fsManager);
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'users', 'hkm@psu.test'), { name: 'hkm', email: 'hkm@psu.test', uid: 'u-hkm', role: 'HOUSEKEEPING_MANAGER', site: 'site-a', isActive: true }));
  await assertFails(setDoc(doc(m, 'staffCodes', 'M1'), { email: 'hkm@psu.test' }));
  await assertFails(setDoc(doc(m, 'staffCodes', 'M2'), { email: people.admin.email }));
  await assertSucceeds(setDoc(doc(m, 'staffCodes', 'M3'), { email: people.tech.email }));
});

test('the filer cannot approve their own submission', async () => {
  await assertFails(updateDoc(doc(as(people.tech), 'submissions', 'sub-pending'), { status: 'APPROVED' }));
});

test('a reviewer can stamp a pending submission but not rewrite its answers', async () => {
  const sup = as(people.fsSupervisor);
  await assertSucceeds(updateDoc(doc(sup, 'submissions', 'sub-pending'), { status: 'APPROVED', 'meta.signoff': { checkedBy: { name: 'x' } } }));
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'submissions', 'sub-pending'), { status: 'PENDING' }));
  await assertFails(updateDoc(doc(sup, 'submissions', 'sub-pending'), { items: [{ id: 'x', question: 'q', answer: 'faked' }] }));
});

test('frontline staff and the other department cannot stamp or reject someone else\'s log', async () => {
  const stamp = { 'meta.signoff': { checkedBy: { name: 'x' } } };
  const reject = { status: 'REJECTED', rejectionReason: 'no' };
  // another technician: no
  await assertFails(updateDoc(doc(as(people.tech2), 'submissions', 'sub-pending'), stamp));
  await assertFails(updateDoc(doc(as(people.tech2), 'submissions', 'sub-pending'), reject));
  // a housekeeper (other department, frontline): no
  await assertFails(updateDoc(doc(as(people.housekeeper), 'submissions', 'sub-pending'), stamp));
  // a housekeeping supervisor on a food-safety log: no
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'users', 'hks@psu.test'), { name: 'hks', email: 'hks@psu.test', uid: 'u-hks', role: 'HOUSEKEEPING_SUPERVISOR', site: 'site-a', isActive: true }));
  await assertFails(updateDoc(doc(as({ uid: 'u-hks', email: 'hks@psu.test' }), 'submissions', 'sub-pending'), stamp));
  // the food-safety supervisor and the admin: yes
  await assertSucceeds(updateDoc(doc(as(people.fsSupervisor), 'submissions', 'sub-pending'), stamp));
  await assertSucceeds(updateDoc(doc(as(people.admin), 'submissions', 'sub-pending'), { 'meta.signoff': { checkedBy: { name: 'x' }, approvedBy: { name: 'y' } } }));
});

test('a deactivated supervisor cannot stamp', async () => {
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'users', people.fsSupervisor.email), { isActive: false }));
  await assertFails(updateDoc(doc(as(people.fsSupervisor), 'submissions', 'sub-pending'), { 'meta.signoff': { checkedBy: { name: 'x' } } }));
});

test('submissions can never be hard-deleted', async () => {
  await assertFails(deleteDoc(doc(as(people.tech), 'submissions', 'sub-pending')));
  await assertFails(deleteDoc(doc(as(people.admin), 'submissions', 'sub-pending')));
});

test('chain of command: a superior can send back an APPROVED log and delete it', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'submissions', 'sub-approved'), {
      userId: people.tech.uid, userName: 'tech', role: 'FOOD_SAFETY_TECHNICIAN', siteId: 'site-a', siteName: 'A',
      timestamp: '2026-11-01T00:00:00.000Z', type: 'TEMP_CONTROL', status: 'APPROVED', items: [], meta: { signoff: { checkedBy: { name: 'x' } } },
    });
  });
  const back = { status: 'REJECTED', rejectionReason: 'Recheck 16:00', 'meta.signoff': {}, 'meta.returned': { name: 'Sup', note: 'Recheck 16:00' } };
  await assertSucceeds(updateDoc(doc(as(people.fsSupervisor), 'submissions', 'sub-approved'), back));
  await assertSucceeds(updateDoc(doc(as(people.fsManager), 'submissions', 'sub-approved'), { deletedAt: 'now', deletedBy: { name: 'M' } }));
});

test('chain of command: a manager can send an APPROVED log back to the supervisor (PENDING); a peer cannot', async () => {
  const approved = {
    userId: people.tech.uid, userName: 'tech', role: 'FOOD_SAFETY_TECHNICIAN', siteId: 'site-a', siteName: 'A',
    timestamp: '2026-11-01T00:00:00.000Z', type: 'COOKING_SERVICE', status: 'APPROVED', items: [],
    meta: { signoff: { checkedBy: { userId: 'sup', name: 'Sup' }, approvedBy: { userId: 'mgr', name: 'Mgr' } } },
  };
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'submissions', 'sub-to-sup'), approved);
    await setDoc(doc(ctx.firestore(), 'submissions', 'sub-filer-reopen'), approved);
  });
  const toSup = { status: 'PENDING', 'meta.signoff': {}, 'meta.returned': { name: 'Mgr', note: 'Recheck', to: 'reviewer', toStep: 'checkedBy', toUserId: 'sup' } };
  await assertSucceeds(updateDoc(doc(as(people.fsManager), 'submissions', 'sub-to-sup'), toSup));
  // A peer of the filer still can't.
  await assertFails(updateDoc(doc(as(people.tech2), 'submissions', 'sub-filer-reopen'), toSup));
});

test('chain of command: peers, juniors and other departments cannot send back or delete', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'submissions', 'sub-sup'), {
      userId: people.fsSupervisor.uid, userName: 'sup', role: 'FOOD_SAFETY_SUPERVISOR', siteId: 'site-a', siteName: 'A',
      timestamp: '2026-11-01T00:00:00.000Z', type: 'COOKING_SERVICE', status: 'APPROVED', items: [], meta: {},
    });
  });
  const back = { status: 'REJECTED', rejectionReason: 'x' };
  const del = { deletedAt: 'now', deletedBy: { name: 'x' } };
  // another supervisor (same rank): no
  await assertFails(updateDoc(doc(as(people.fsSupervisorB), 'submissions', 'sub-sup'), back));
  await assertFails(updateDoc(doc(as(people.fsSupervisorB), 'submissions', 'sub-sup'), del));
  // frontline: no
  await assertFails(updateDoc(doc(as(people.tech2), 'submissions', 'sub-pending'), del));
  // housekeeping side can't delete a food-safety log
  await assertFails(updateDoc(doc(as(people.housekeeper), 'submissions', 'sub-pending'), del));
  // a superior still can't rewrite the answers while sending back
  await assertFails(updateDoc(doc(as(people.fsManager), 'submissions', 'sub-sup'), { ...back, items: [{ id: '1' }] }));
  // the manager above them can
  await assertSucceeds(updateDoc(doc(as(people.fsManager), 'submissions', 'sub-sup'), back));
});

// ── corrective actions ─────────────────────────────────────────────
test('the assignee can mark an action done but cannot verify it themselves', async () => {
  const t = as(people.tech);
  await assertFails(updateDoc(doc(t, 'correctiveActions', 'ca-1'), { status: 'VERIFIED', verifiedAt: 'now' }));
  await assertSucceeds(updateDoc(doc(t, 'correctiveActions', 'ca-1'), { status: 'DONE', completedAt: 'now' }));
  await assertFails(updateDoc(doc(t, 'correctiveActions', 'ca-1'), { status: 'VERIFIED', verifiedAt: 'now' }));
  await assertSucceeds(updateDoc(doc(as(people.fsSupervisor), 'correctiveActions', 'ca-1'), { status: 'VERIFIED', verifiedAt: 'now' }));
});

test('only an active supervisor+ in that department can assign action items or issue warnings', async () => {
  const ca = (by) => ({ createdById: by.uid, assignedToId: people.tech.uid, status: 'OPEN', department: 'FOOD_SAFETY', comment: 'x', action: 'y' });
  await assertFails(addDoc(collection(as(people.tech), 'correctiveActions'), ca(people.tech)));
  await assertFails(addDoc(collection(as(people.housekeeper), 'correctiveActions'), { ...ca(people.housekeeper) }));
  await assertSucceeds(addDoc(collection(as(people.fsSupervisor), 'correctiveActions'), ca(people.fsSupervisor)));
  await assertSucceeds(addDoc(collection(as(people.fsManager), 'correctiveActions'), ca(people.fsManager)));
  const w = (by) => ({ supervisorId: by.uid, technicianId: people.tech2.uid, reason: 'late', severity: 'LOW' });
  await assertFails(addDoc(collection(as(people.tech), 'warnings'), w(people.tech)));
  await assertSucceeds(addDoc(collection(as(people.fsSupervisor), 'warnings'), w(people.fsSupervisor)));
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'users', people.fsSupervisor.email), { isActive: false }));
  await assertFails(addDoc(collection(as(people.fsSupervisor), 'warnings'), w(people.fsSupervisor)));
});

test('reported issues are acknowledged / resolved only by leadhand+ in that department', async () => {
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'fieldReports', 'fr-1'), {
    userId: people.tech.uid, department: 'FOOD_SAFETY', siteId: 'site-a', status: 'OPEN', message: 'Chiller broken',
  }));
  const ack = { status: 'ACKNOWLEDGED', acknowledgedBy: 'x', acknowledgedAt: 'now' };
  await assertFails(updateDoc(doc(as(people.tech2), 'fieldReports', 'fr-1'), ack));
  await assertFails(updateDoc(doc(as(people.housekeeper), 'fieldReports', 'fr-1'), ack));
  await assertSucceeds(updateDoc(doc(as(people.fsSupervisor), 'fieldReports', 'fr-1'), ack));
});

// ── Sport & Recreation (Camp Gym Inspection) ───────────────────────
async function seedGym() {
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'submissions', 'gym-1'), {
    userId: people.sportAtt.uid, userName: 'att', role: 'SPORT_ATTENDANT', siteId: 'site-a', siteName: 'A',
    timestamp: '2026-12-01T00:00:00.000Z', type: 'GYM_INSPECTION', status: 'PENDING', items: [], meta: {},
  }));
}

test('Sport Supervisor can check or reject a Gym Inspection; other people cannot', async () => {
  await seedGym();
  const stamp = { status: 'APPROVED', 'meta.signoff': { checkedBy: { name: 'x' } } };
  await assertFails(updateDoc(doc(as(people.sportAtt2), 'submissions', 'gym-1'), stamp));
  await assertFails(updateDoc(doc(as(people.fsSupervisor), 'submissions', 'gym-1'), stamp));
  await assertFails(updateDoc(doc(as(people.fsManager), 'submissions', 'gym-1'), stamp));
  await assertSucceeds(updateDoc(doc(as(people.sportSup), 'submissions', 'gym-1'), { status: 'REJECTED', rejectionReason: 'redo' }));
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'submissions', 'gym-1'), { status: 'PENDING' }));
  await assertSucceeds(updateDoc(doc(as(people.sportSup), 'submissions', 'gym-1'), stamp));
});

test('Sport Supervisor can send back / delete an Attendant inspection; a Food Safety Supervisor cannot', async () => {
  await seedGym();
  await assertFails(updateDoc(doc(as(people.fsSupervisor), 'submissions', 'gym-1'), { deletedAt: 'now', deletedBy: 'x' }));
  await assertSucceeds(updateDoc(doc(as(people.sportSup), 'submissions', 'gym-1'), { deletedAt: 'now', deletedBy: 'x' }));
});

test('a Sport Attendant can raise action items only from an inspection, only for Sport', async () => {
  const ca = (by, extra = {}) => ({ createdById: by.uid, assignedToId: people.sportSup.uid, status: 'OPEN', department: 'SPORT_RECREATION', sourceType: 'SUBMISSION', comment: 'x', action: 'y', ...extra });
  await assertSucceeds(addDoc(collection(as(people.sportAtt), 'correctiveActions'), ca(people.sportAtt)));
  await assertFails(addDoc(collection(as(people.sportAtt), 'correctiveActions'), ca(people.sportAtt, { sourceType: 'MANUAL' })));
  await assertFails(addDoc(collection(as(people.sportAtt), 'correctiveActions'), ca(people.sportAtt, { department: 'FOOD_SAFETY' })));
  // Food Safety frontline can't use the Sport exception.
  await assertFails(addDoc(collection(as(people.tech), 'correctiveActions'), ca(people.tech)));
  // Sport Supervisor assigns by hand; a Food Safety Supervisor can't assign into Sport.
  await assertSucceeds(addDoc(collection(as(people.sportSup), 'correctiveActions'), ca(people.sportSup, { sourceType: 'MANUAL', assignedToId: people.sportAtt.uid })));
  await assertFails(addDoc(collection(as(people.fsSupervisor), 'correctiveActions'), ca(people.fsSupervisor, { sourceType: 'MANUAL' })));
});

test('Sport chat: Attendant <-> own Sport Supervisor, not other departments', async () => {
  await assertSucceeds(addDoc(collection(as(people.sportAtt), 'messages'), msg(people.sportAtt, people.sportSup)));
  await assertFails(addDoc(collection(as(people.sportAtt), 'messages'), msg(people.sportAtt, people.fsSupervisor)));
  await assertFails(addDoc(collection(as(people.sportAtt), 'messages'), msg(people.sportAtt, people.sportAtt2)));
});

// ── chat ───────────────────────────────────────────────────────────
function msg(from, to, extra = {}) {
  return {
    fromId: from.uid, fromEmail: from.email, toId: to.uid, toEmail: to.email,
    participants: [from.uid, to.uid], read: false, text: 'hello', sentAt: serverTimestamp(), ...extra,
  };
}

test('frontline can message their own site supervisor, not a manager or another site', async () => {
  await assertSucceeds(addDoc(collection(as(people.tech), 'messages'), msg(people.tech, people.fsSupervisor)));
  await assertFails(addDoc(collection(as(people.tech), 'messages'), msg(people.tech, people.fsManager)));
  await assertFails(addDoc(collection(as(people.tech), 'messages'), msg(people.tech, people.fsSupervisorB)));
  await assertFails(addDoc(collection(as(people.tech), 'messages'), msg(people.tech, people.tech2)));
});

test('nobody can send a message as someone else', async () => {
  await assertFails(addDoc(collection(as(people.tech2), 'messages'), msg(people.tech, people.fsSupervisor)));
});

test('only the two participants can read a message', async () => {
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'messages', 'msg-1'), {
    ...msg(people.tech, people.fsSupervisor), sentAt: Timestamp.now(),
  }));
  await assertSucceeds(getDoc(doc(as(people.fsSupervisor), 'messages', 'msg-1')));
  await assertFails(getDoc(doc(as(people.tech2), 'messages', 'msg-1')));
  await assertFails(getDoc(doc(as(people.fsManager), 'messages', 'msg-1')));
});

test('a message can no longer be edited after 15 minutes', async () => {
  const old = Timestamp.fromMillis(Date.now() - 20 * 60 * 1000);
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'messages', 'msg-old'), {
    ...msg(people.tech, people.fsSupervisor), sentAt: old,
  }));
  await assertFails(updateDoc(doc(as(people.tech), 'messages', 'msg-old'), { text: 'changed', editedAt: 'now' }));
});

// ── push tokens ────────────────────────────────────────────────────
test('push tokens are never readable from the app', async () => {
  await assertFails(getDoc(doc(as(people.tech), 'pushTokens', 'tok-1')));
  await assertFails(getDoc(doc(as(people.admin), 'pushTokens', 'tok-1')));
});

// ── missed-check alerts ────────────────────────────────────────────
test('managers and admins can edit check schedules; supervisors and frontline cannot', async () => {
  const sched = { siteId: 'site-a', type: 'TEMP_CONTROL', slots: ['08'], active: true };
  await assertSucceeds(setDoc(doc(as(people.fsManager), 'checkSchedules', 's1'), sched));
  await assertSucceeds(setDoc(doc(as(people.admin), 'checkSchedules', 's2'), sched));
  await assertFails(setDoc(doc(as(people.fsSupervisor), 'checkSchedules', 's3'), sched));
  await assertFails(setDoc(doc(as(people.tech), 'checkSchedules', 's4'), sched));
  await assertSucceeds(getDoc(doc(as(people.fsSupervisor), 'checkSchedules', 's1')));
});

test('missed checks are readable by staff but written only by the server', async () => {
  await assertSucceeds(getDoc(doc(as(people.fsSupervisor), 'missedChecks', 'm-1')));
  await assertFails(updateDoc(doc(as(people.admin), 'missedChecks', 'm-1'), { resolvedAt: 'now' }));
  await assertFails(deleteDoc(doc(as(people.fsManager), 'missedChecks', 'm-1')));
  await assertFails(getDoc(doc(anon(), 'missedChecks', 'm-1')));
});

// ── custom checklists ──────────────────────────────────────────────
const checklist = (by, extra = {}) => ({
  title: 'Kitchen closing', department: 'FOOD_SAFETY', fillerRoles: ['FOOD_SAFETY_TECHNICIAN'], siteIds: ['site-a'],
  items: [{ id: 'i1', label: 'Gas off', kind: 'yesno', required: true }], active: true,
  createdAt: '2026-12-28T00:00:00.000Z', createdBy: by.uid, createdByName: 'x', ...extra,
});

test('managers make checklists for their own department; admins for any; others none', async () => {
  await assertSucceeds(setDoc(doc(as(people.fsManager), 'checklistTemplates', 'c1'), checklist(people.fsManager)));
  await assertSucceeds(setDoc(doc(as(people.admin), 'checklistTemplates', 'c2'), checklist(people.admin, { department: 'HOUSEKEEPING', fillerRoles: ['HOUSEKEEPER'] })));
  await assertFails(setDoc(doc(as(people.fsManager), 'checklistTemplates', 'c3'), checklist(people.fsManager, { department: 'HOUSEKEEPING' })));
  await assertFails(setDoc(doc(as(people.fsSupervisor), 'checklistTemplates', 'c4'), checklist(people.fsSupervisor)));
  await assertFails(setDoc(doc(as(people.tech), 'checklistTemplates', 'c5'), checklist(people.tech)));
  // Filed as someone else, empty, or with unknown fields: refused.
  await assertFails(setDoc(doc(as(people.fsManager), 'checklistTemplates', 'c6'), checklist(people.admin)));
  await assertFails(setDoc(doc(as(people.fsManager), 'checklistTemplates', 'c7'), checklist(people.fsManager, { items: [] })));
  await assertFails(setDoc(doc(as(people.fsManager), 'checklistTemplates', 'c8'), checklist(people.fsManager, { score: 5 })));
  // Everyone signed in reads them (fillers need to); a manager can't move
  // another department's checklist into theirs.
  await assertSucceeds(getDoc(doc(as(people.tech), 'checklistTemplates', 'c1')));
  await assertFails(getDoc(doc(anon(), 'checklistTemplates', 'c1')));
  await assertFails(updateDoc(doc(as(people.fsManager), 'checklistTemplates', 'c2'), { department: 'FOOD_SAFETY' }));
  await assertFails(deleteDoc(doc(as(people.fsManager), 'checklistTemplates', 'c2')));
  await assertSucceeds(updateDoc(doc(as(people.fsManager), 'checklistTemplates', 'c1'), { active: false }));
  await assertSucceeds(deleteDoc(doc(as(people.fsManager), 'checklistTemplates', 'c1')));
});

test('AI usage counters are server-only', async () => {
  await assertFails(getDoc(doc(as(people.admin), 'aiUsage', 'u-admin_2026-12-28')));
  await assertFails(setDoc(doc(as(people.fsManager), 'aiUsage', 'u-fsm_2026-12-28'), { drafts: 0 }));
});

// ── monitoring ─────────────────────────────────────────────────────
test('the app can report its own errors, but only admins can read them', async () => {
  const report = (p, extra = {}) => ({
    source: 'app', kind: 'error', fingerprint: 'abc', message: 'boom', stack: 'at x', path: '/',
    uid: p.uid, role: p.role, appVersion: 'dev', userAgent: 'test', createdAt: serverTimestamp(), ...extra,
  });
  const ref = await assertSucceeds(addDoc(collection(as(people.tech), 'appErrors'), report(people.tech)));
  await assertFails(addDoc(collection(as(people.tech), 'appErrors'), report(people.tech2)));
  await assertFails(addDoc(collection(as(people.tech), 'appErrors'), report(people.tech, { source: 'server' })));
  await assertFails(addDoc(collection(as(people.tech), 'appErrors'), report(people.tech, { extra: 'x' })));
  await assertFails(addDoc(collection(as(people.tech), 'appErrors'), report(people.tech, { message: 'x'.repeat(501) })));
  await assertFails(addDoc(collection(anon(), 'appErrors'), report(people.tech)));
  await assertFails(getDoc(doc(as(people.fsManager), 'appErrors', ref.id)));
  await assertSucceeds(getDoc(doc(as(people.admin), 'appErrors', ref.id)));
  await assertFails(deleteDoc(doc(as(people.admin), 'appErrors', ref.id)));
});
