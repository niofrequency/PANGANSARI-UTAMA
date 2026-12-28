import { describe, expect, it } from 'vitest';
import { ChecklistTemplate } from '../../src/types';
import { answersFromLog, checklistDepartmentsFor, checklistResult, checklistsFor, cleanItems, missingRequired, templateProblems } from '../../src/lib/checklists';
import { chainOf, reviewQueueFor } from '../../src/lib/logLifecycle';
import { departmentOf, logTitle } from '../../src/data/opsLogsCatalog';
import { hasProblem } from '../../src/lib/problemRate';
import { log, user } from './fixtures';

const items = cleanItems([
  { id: 'gas', label: 'Gas off', labelId: 'Gas mati', kind: 'yesno' },
  { id: 'chill', label: 'Chiller', kind: 'number', unit: '°C', min: 5, max: 0 },
  { id: 'note', label: 'Notes', kind: 'text', required: false },
]);
const tpl: ChecklistTemplate = {
  id: 'c1', title: 'Closing', titleId: 'Penutupan', department: 'FOOD_SAFETY', fillerRoles: ['FOOD_SAFETY_TECHNICIAN'],
  siteIds: ['site-a'], items, active: true, createdAt: '', createdBy: 'm', createdByName: 'M',
};

describe('custom checklists', () => {
  it('cleans drafts: swaps reversed limits, drops empty items, defaults kind', () => {
    expect(items[1]).toMatchObject({ min: 0, max: 5, unit: '°C' });
    expect(cleanItems([{ label: '  ' }, { label: 'x', kind: 'weird' }])).toEqual([expect.objectContaining({ label: 'x', kind: 'yesno', required: true })]);
  });

  it('who makes and who fills', () => {
    expect(checklistDepartmentsFor('FOOD_SAFETY_MANAGER')).toEqual(['FOOD_SAFETY']);
    expect(checklistDepartmentsFor('FOOD_SAFETY_SUPERVISOR')).toEqual([]);
    expect(checklistsFor(user('t', 'FOOD_SAFETY_TECHNICIAN'), [tpl])).toHaveLength(1);
    expect(checklistsFor(user('t', 'FOOD_SAFETY_TECHNICIAN', 'site-b'), [tpl])).toHaveLength(0);
    expect(checklistsFor(user('h', 'HOUSEKEEPER'), [tpl])).toHaveLength(0);
    expect(checklistsFor(user('t', 'FOOD_SAFETY_TECHNICIAN'), [{ ...tpl, active: false }])).toHaveLength(0);
    expect(templateProblems({ ...tpl, title: '', fillerRoles: [] })).toEqual(['checklists.problem.title', 'checklists.problem.roles']);
  });

  it('scores answers and flags out-of-range readings as a problem', () => {
    const answers = { gas: { value: true }, chill: { value: '9', remarks: 'door open' } };
    expect(missingRequired(items, answers)).toEqual([]);
    expect(missingRequired(items, { gas: { value: true } }).map(i => i.id)).toEqual(['chill']);
    const r = checklistResult(items, answers, 'id');
    expect(r.outOfRange).toBe(true);
    expect(r.score).toBe(50);
    expect(r.items[0]).toMatchObject({ question: 'Gas mati', answer: true });
    expect(r.items[1]).toMatchObject({ answer: '9 °C', remarks: 'door open · 0–5 °C' });
    const s = log({ type: 'CUSTOM_CHECKLIST', items: r.items, meta: { outOfRange: r.outOfRange, checklist: { templateId: 'c1', title: 'Closing', titleId: 'Penutupan', department: 'FOOD_SAFETY' } } });
    expect(hasProblem(s)).toBe(true);
    // Back to answers for "fix and resend": unit and limit note stripped.
    expect(answersFromLog(items, s).chill).toEqual({ value: '9', remarks: 'door open', photoUrl: undefined });
  });

  it('goes through the department review chain with its own title', () => {
    const s = log({ type: 'CUSTOM_CHECKLIST', role: 'FOOD_SAFETY_TECHNICIAN', userId: 't', meta: { checklist: { templateId: 'c1', title: 'Closing', titleId: 'Penutupan', department: 'FOOD_SAFETY' } } });
    expect(chainOf(s)).toEqual(['checkedBy', 'approvedBy']);
    expect(departmentOf(s)).toBe('FOOD_SAFETY');
    expect(logTitle(s, (k) => k, 'id')).toBe('Penutupan');
    expect(reviewQueueFor(user('sup', 'FOOD_SAFETY_SUPERVISOR'), [s]).mine).toHaveLength(1);
    expect(reviewQueueFor(user('hs', 'HOUSEKEEPING_SUPERVISOR'), [s]).mine).toHaveLength(0);
  });
});
