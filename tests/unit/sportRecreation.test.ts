import { describe, expect, it } from 'vitest';
import { reviewDepartments, reviewQueueFor, stampProblem } from '../../src/lib/logLifecycle';
import { audienceOf } from '../../src/lib/dataScope';
import { canChatRoles } from '../../src/lib/chatPolicy';
import { roleFor } from '../../src/lib/employeeImport';
import { departmentOf } from '../../src/data/opsLogsCatalog';
import { canManageSubmission as canActOnSubmission } from '../../src/lib/submissionAuthority';
import type { Site } from '../../src/types';
import { log, user } from './fixtures';

// Sport & Recreation (Camp Gym Inspection): Attendant files, Supervisor
// checks — one step, no Leadhand or Manager tier.
const gym = (over = {}) => log({ type: 'GYM_INSPECTION', role: 'SPORT_ATTENDANT', userId: 'att', ...over });

describe('Sport & Recreation', () => {
  it('is its own department', () => {
    expect(departmentOf({ type: 'GYM_INSPECTION', role: 'SPORT_ATTENDANT' })).toBe('SPORT_RECREATION');
    expect(reviewDepartments('SPORT_SUPERVISOR')).toEqual(['SPORT_RECREATION']);
    expect(reviewDepartments('GENERAL_MANAGER')).toContain('SPORT_RECREATION');
    expect(reviewDepartments('FOOD_SAFETY_SUPERVISOR')).not.toContain('SPORT_RECREATION');
  });

  it('the Sport Supervisor at the site gets the inspection to check (badge count)', () => {
    const sup = user('sup', 'SPORT_SUPERVISOR');
    const q = reviewQueueFor(sup, [gym()]);
    expect(q.mine).toHaveLength(1);
    expect(stampProblem(q.mine[0], sup.id, 'checkedBy')).toBeNull();
  });

  it('other departments and other sites do not see it', () => {
    expect(reviewQueueFor(user('fs', 'FOOD_SAFETY_SUPERVISOR'), [gym()]).mine).toHaveLength(0);
    expect(reviewQueueFor(user('hk', 'HOUSEKEEPING_SUPERVISOR'), [gym()]).mine).toHaveLength(0);
    expect(reviewQueueFor(user('sup2', 'SPORT_SUPERVISOR', 'site-b'), [gym()]).mine).toHaveLength(0);
    // Cross-site reviewer (e.g. for BC / KK Sport & Rechall) via Site Access.
    expect(reviewQueueFor(user('sup3', 'SPORT_SUPERVISOR', 'site-b', { assignedSites: ['site-b', 'site-a'] }), [gym()]).mine).toHaveLength(1);
  });

  it('Supervisor can send back / delete an Attendant log; not another department', () => {
    expect(canActOnSubmission(user('sup', 'SPORT_SUPERVISOR'), gym())).toBe(true);
    expect(canActOnSubmission(user('fs', 'FOOD_SAFETY_SUPERVISOR'), gym())).toBe(false);
  });

  it('Attendants load like frontline staff, Supervisors like reviewers', () => {
    expect(audienceOf('SPORT_ATTENDANT')).toBe('frontline');
    expect(audienceOf('SPORT_SUPERVISOR')).toBe('reviewer');
  });

  it('chat: Attendant <-> Sport Supervisor only', () => {
    expect(canChatRoles('SPORT_ATTENDANT', 'SPORT_SUPERVISOR')).toBe(true);
    expect(canChatRoles('SPORT_ATTENDANT', 'SPORT_ATTENDANT')).toBe(false);
    expect(canChatRoles('SPORT_ATTENDANT', 'FOOD_SAFETY_SUPERVISOR')).toBe(false);
    expect(canChatRoles('SPORT_SUPERVISOR', 'GENERAL_MANAGER')).toBe(true);
    expect(canChatRoles('SPORT_SUPERVISOR', 'HOUSEKEEPING_SUPERVISOR')).toBe(false);
  });

  it('bulk import maps Sport job titles', () => {
    const hall = { id: 'loc-68-sport-rechall', name: '68 Sport & Rechall', kind: 'sport' } as Site;
    const camp = { id: 'loc-38-camp', name: '38 Camp Services', kind: 'camp' } as Site;
    expect(roleFor('Sport Attendant II', hall)).toBe('SPORT_ATTENDANT');
    expect(roleFor('Instruktur Gym', hall)).toBe('SPORT_ATTENDANT');
    expect(roleFor('Sport Attendant I', camp)).toBe('SPORT_ATTENDANT');
    expect(roleFor('Supervisor Instructor Aerobic', hall)).toBe('SPORT_SUPERVISOR');
    expect(roleFor('Asst. Manager', hall)).toBe('SPORT_SUPERVISOR');
    expect(roleFor('L/H Instructur', hall)).toBe('SPORT_SUPERVISOR');
    // Not sport jobs stay as before.
    expect(roleFor('Camp Attendant', camp)).toBe('HOUSEKEEPER');
  });
});

describe('import: people already in the app', () => {
  it('offers a role update when the HR title now maps to a Sport role', async () => {
    const { planImport, roleUpdatesFor } = await import('../../src/lib/employeeImport');
    const { SITES } = await import('../../src/data/mockData');
    const rows = [
      { staffId: '265113', name: 'JERRY', locationText: '68 SPORT & RECHALL', title: 'SUPERVISOR' },
      { staffId: '815361', name: 'SAUL', locationText: '68 SPORT & RECHALL', title: 'ASST. MANAGER' },
      { staffId: '900009', name: 'SAME', locationText: '68 SPORT & RECHALL', title: 'SUPERVISOR' },
      { staffId: '900010', name: 'BOSS', locationText: '68 SPORT & RECHALL', title: 'SUPERVISOR' },
    ];
    const plan = planImport(rows, SITES, new Set(['265113', '815361', '900009', '900010']));
    expect(plan.every(p => p.skip === 'exists')).toBe(true);
    const users = [
      { id: 'a', name: 'Jerry', role: 'HOUSEKEEPING_SUPERVISOR' as const, staffCode: '265113' },
      { id: 'b', name: 'Saul', role: 'HOUSEKEEPING_MANAGER' as const, staffCode: '815361' },
      { id: 'c', name: 'Same', role: 'SPORT_SUPERVISOR' as const, staffCode: '900009' },
      { id: 'd', name: 'Boss', role: 'ADMIN' as const, staffCode: '900010' },
    ];
    expect(roleUpdatesFor(plan, users).map(u => [u.userId, u.from, u.to])).toEqual([
      ['a', 'HOUSEKEEPING_SUPERVISOR', 'SPORT_SUPERVISOR'],
      ['b', 'HOUSEKEEPING_MANAGER', 'SPORT_SUPERVISOR'],
    ]);
  });
});

describe('stale release detection', () => {
  it('recognises a missing code file from an older release', async () => {
    const { isStaleBuildError } = await import('../../src/lib/staleBuild');
    expect(isStaleBuildError(new TypeError("'text/html' is not a valid JavaScript MIME type.")))
      .toBe(true);
    expect(isStaleBuildError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/SupervisorPortal-D7v.js'))).toBe(true);
    expect(isStaleBuildError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isStaleBuildError(new Error('Missing or insufficient permissions.'))).toBe(false);
    expect(isStaleBuildError(new TypeError("undefined is not an object (evaluating 't.filter')"))).toBe(false);
  });
});

describe('import SITE ACCESS column', () => {
  it('reads the column and plans access updates for people in the app', async () => {
    const { extractEmployees, planImport, accessUpdatesFor } = await import('../../src/lib/employeeImport');
    const { SITES } = await import('../../src/data/mockData');
    const rows = extractEmployees([{ name: 'ALL EMPLOYEE', rows: [
      ['NO', 'NO. ID', 'NAMA', 'LOKASI KERJA', 'JABATAN', 'SITE ACCESS'],
      ['1', '265113', 'JERRY', '68 SPORT & RECHALL', 'SUPERVISOR', 'BC Sport & Rechall, KK SPORT & RECHALL'],
      ['2', '812994', 'MEIDY', '68 SPORT & RECHALL', 'SUPERVISOR', 'BC Sport & Rechall; Nowhere Camp'],
      ['3', '852401', 'DWI', '68 SPORT & RECHALL', 'SUPERVISOR', 'BC Sport & Rechall, KK Sport & Rechall'],
      ['4', '899941', 'SOPIYAN', '72 SPORT & RECHALL', 'SUPERVISOR', 'ALL'],
      ['5', '900001', 'NO ACCESS', '68 SPORT & RECHALL', 'SUPERVISOR', ''],
    ] }])!;
    const plan = planImport(rows, SITES, new Set(['265113', '812994', '852401', '899941', '900001']));
    expect(plan[0].access).toEqual(['loc-68-sport-rechall', 'loc-bc-sport-rechall', 'loc-kk-sport-rechall']);
    expect(plan[1].accessUnknown).toEqual(['Nowhere Camp']);
    expect(plan[3].access).toBe('ALL');
    expect(plan[4].access).toBeUndefined();
    const users = [
      { id: 'a', name: 'Jerry', role: 'SPORT_SUPERVISOR' as const, staffCode: '265113' },
      { id: 'b', name: 'Meidy', role: 'SPORT_SUPERVISOR' as const, staffCode: '812994' },
      { id: 'c', name: 'Dwi', role: 'SPORT_SUPERVISOR' as const, staffCode: '852401', assignedSites: ['loc-kk-sport-rechall', 'loc-bc-sport-rechall', 'loc-68-sport-rechall'] },
      { id: 'd', name: 'Sopiyan', role: 'SPORT_SUPERVISOR' as const, staffCode: '899941' },
    ];
    expect(accessUpdatesFor(plan, users).map(u => [u.userId, u.to])).toEqual([
      ['a', ['loc-68-sport-rechall', 'loc-bc-sport-rechall', 'loc-kk-sport-rechall']],
      ['b', ['loc-68-sport-rechall', 'loc-bc-sport-rechall']],
      ['d', 'ALL'],
    ]);
  });
});
