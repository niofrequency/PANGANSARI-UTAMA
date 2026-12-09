import { test, expect, Page } from '@playwright/test';
import { U, seed, signInAs, failOnPageErrors, stored, now } from './helpers';

// Sport & Recreation: the Attendant files a Camp Gym Inspection, the
// Sport Supervisor checks it (one-step chain) or sends it back.
const SITE = 'loc-68-sport-rechall';
const att = U('att', 'Andi', 'Atlet', 'SPORT_ATTENDANT', SITE);
const sup = U('ssup', 'Sari', 'Olahraga', 'SPORT_SUPERVISOR', SITE);
const fsSup = U('fsup', 'Fajar', 'Pengawas', 'FOOD_SAFETY_SUPERVISOR', SITE);
const users = [att, sup, fsSup];

const gymLog = (id: string, extra: Record<string, unknown> = {}) => ({
  id, userId: 'att', userName: 'Andi Atlet', role: 'SPORT_ATTENDANT', siteId: SITE, siteName: '68 Sport & Rechall',
  timestamp: now(), type: 'GYM_INSPECTION', status: 'PENDING', score: 100,
  items: [{ id: 'gym-1-1', question: 'Floor clean', answer: 'C' }],
  meta: { facility: 'Main gym', shift: 'day', signoff: { draftedBy: { userId: 'att', name: 'Andi Atlet', at: now() } } },
  ...extra,
});

async function nav(page: Page, label: RegExp) {
  await page.locator('button:visible', { hasText: label }).first().click();
  await page.waitForTimeout(400);
}

test('attendant files a gym inspection; an NC item raises an action item for the supervisor', async ({ page }) => {
  const noErrors = failOnPageErrors(page);
  await seed(page, { users, as: att });
  await page.getByRole('button', { name: /New Inspection/ }).first().click();
  await page.getByPlaceholder(/68 Sport & Rec Hall Gym/).fill('68 Gym');
  // Open every category, answer everything C, then make the first item NC.
  const headers = page.locator('button:has-text("answered")');
  const n = await headers.count();
  for (let i = 1; i < n; i++) await headers.nth(i).click();
  await page.waitForTimeout(400);
  const cButtons = page.locator('button:text-is("C")');
  expect(await cButtons.count()).toBe(40);
  for (let i = 0; i < 40; i++) await cButtons.nth(i).click();
  await page.locator('button:text-is("NC")').first().click();
  await page.getByPlaceholder(/Corrective action to apply/).fill('Replace torn mat');
  await page.locator('select:visible').first().selectOption({ label: 'Sari Olahraga' });
  await page.locator('input[type=date]:visible').first().fill('2030-01-31');
  await page.getByRole('button', { name: /Submit Gym Inspection/ }).click();

  const gymStatus = () => page.evaluate(() => JSON.parse(localStorage.getItem('psu_submissions_v4') || '[]')
    .find((s: { type: string }) => s.type === 'GYM_INSPECTION')?.status);
  await expect.poll(gymStatus).toBe('PENDING');
  const actions = await page.evaluate(() => JSON.parse(localStorage.getItem('psu_corrective_actions_v1') || '[]'));
  expect(actions).toHaveLength(1);
  expect(actions[0]).toMatchObject({ department: 'SPORT_RECREATION', assignedToId: 'ssup', createdById: 'att' });

  // The Sport Supervisor has it waiting (badge) and the action item.
  await signInAs(page, sup);
  await expect(page.locator('text=Andi Atlet >> visible=true').first()).toBeVisible();
  await nav(page, /Action/);
  await expect(page.locator('text=Replace torn mat >> visible=true').first()).toBeVisible();
  noErrors();
});

test('sport supervisor checks a gym inspection and it is approved', async ({ page }) => {
  const noErrors = failOnPageErrors(page);
  await seed(page, { users, submissions: [gymLog('g1')], as: sup });
  await page.locator('text=Andi Atlet >> visible=true').first().click();
  await page.getByRole('button', { name: /Stamp — Checked/ }).click();
  await page.getByRole('button', { name: /Stamp without signature/ }).click();
  await expect.poll(async () => (await stored(page, 'g1')).status).toBe('APPROVED');
  noErrors();
});

test('a food safety supervisor at the same site does not get sport inspections', async ({ page }) => {
  await seed(page, { users, submissions: [gymLog('g2')], as: fsSup });
  await page.locator('nav button[title="Ops Logs"]').first().click().catch(() => {});
  await page.waitForTimeout(600);
  await expect(page.locator('text=Andi Atlet >> visible=true')).toHaveCount(0);
});

test('sent back: the attendant sees the comment and can fix and resend', async ({ page }) => {
  const noErrors = failOnPageErrors(page);
  await seed(page, { users, submissions: [gymLog('g3')], as: sup });
  await page.locator('text=Andi Atlet >> visible=true').first().click();
  await page.getByRole('button', { name: /^Reject$/ }).first().click();
  await page.locator('textarea:visible').fill('Photo of the mat missing');
  await page.getByRole('button', { name: /Send back/ }).click();
  await expect.poll(async () => (await stored(page, 'g3')).status).toBe('REJECTED');

  await signInAs(page, att);
  await nav(page, /Sent back|Rejected/);
  await expect(page.locator('text=Photo of the mat missing >> visible=true').first()).toBeVisible();
  await page.getByRole('button', { name: /Open & fix/ }).first().click();
  await page.getByRole('button', { name: /Edit & resend|Edit/ }).first().click();
  await expect(page.getByRole('button', { name: /Submit Gym Inspection/ })).toBeVisible();
  noErrors();
});

test('admin drops an employee list on the Import box and sees the Sport roles', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'drag and drop is a desktop action');
  const noErrors = failOnPageErrors(page);
  const admin = U('adm', 'Ada', 'Admin', 'ADMIN', 'site-townsite', { assignedSites: 'ALL' });
  await seed(page, { users: [admin], as: admin });
  await page.locator('nav button[title="Import"]').first().click();
  const csv = 'NO,NO. ID,NAMA,LOKASI KERJA,JABATAN\n1,900001,TEST ONE,68 SPORT & RECHALL,SPORT ATTENDANT III\n2,900002,TEST TWO,72 SPORT & RECHALL,SPORT ATTENDANT II\n3,900003,TEST THREE,68 SPORT & RECHALL,SUPERVISOR\n';
  const dt = await page.evaluateHandle((text) => {
    const d = new DataTransfer();
    d.items.add(new File([text], 'sport.csv', { type: 'text/csv' }));
    return d;
  }, csv);
  await page.getByTestId('import-drop').dispatchEvent('dragover', { dataTransfer: dt });
  await page.getByTestId('import-drop').dispatchEvent('drop', { dataTransfer: dt });
  await expect(page.locator('text=Sport Attendant >> visible=true').first()).toBeVisible();
  await expect(page.locator('text=Sport Supervisor >> visible=true').first()).toBeVisible();
  noErrors();
});

test('import updates the role of supervisors already in the app as Housekeeping', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'admin import runs once');
  const noErrors = failOnPageErrors(page);
  const admin = U('adm', 'Ada', 'Admin', 'ADMIN', 'site-townsite', { assignedSites: 'ALL' });
  const old = U('jw', 'Jerry', 'Wawoh', 'HOUSEKEEPING_SUPERVISOR', 'loc-68-sport-rechall', { staffCode: '265113' });
  await seed(page, { users: [admin, old], as: admin });
  await page.locator('nav button[title="Import"]').first().click();
  const csv = 'NO,NO. ID,NAMA,LOKASI KERJA,JABATAN\n1,265113,JERRY WAWOH,68 SPORT & RECHALL,SUPERVISOR\n';
  const dt = await page.evaluateHandle((text) => {
    const d = new DataTransfer();
    d.items.add(new File([text], 'sup.csv', { type: 'text/csv' }));
    return d;
  }, csv);
  await page.getByTestId('import-drop').dispatchEvent('drop', { dataTransfer: dt });
  const card = page.getByTestId('role-updates');
  await expect(card).toContainText('Jerry Wawoh');
  await card.getByRole('button', { name: /Update roles \(1\)/ }).click();
  await expect(card).toContainText('Roles updated: 1');
  const role = await page.evaluate(() => JSON.parse(localStorage.getItem('psu_users_v4') || '[]').find((u: { id: string }) => u.id === 'jw')?.role);
  expect(role).toBe('SPORT_SUPERVISOR');
  noErrors();
});

test('import SITE ACCESS column gives a supervisor extra sites', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'admin import runs once');
  const noErrors = failOnPageErrors(page);
  const admin = U('adm', 'Ada', 'Admin', 'ADMIN', 'site-townsite', { assignedSites: 'ALL' });
  const sup = U('jw', 'Jerry', 'Wawoh', 'SPORT_SUPERVISOR', 'loc-68-sport-rechall', { staffCode: '265113' });
  await seed(page, { users: [admin, sup], as: admin });
  await page.locator('nav button[title="Import"]').first().click();
  const csv = 'NO,NO. ID,NAMA,LOKASI KERJA,JABATAN,SITE ACCESS\n1,265113,JERRY WAWOH,68 SPORT & RECHALL,SUPERVISOR,"BC Sport & Rechall, KK Sport & Rechall"\n';
  const dt = await page.evaluateHandle((text) => {
    const d = new DataTransfer();
    d.items.add(new File([text], 'access.csv', { type: 'text/csv' }));
    return d;
  }, csv);
  await page.getByTestId('import-drop').dispatchEvent('drop', { dataTransfer: dt });
  const card = page.getByTestId('access-updates');
  await expect(card).toContainText('KK Sport & Rechall');
  await card.getByRole('button', { name: /Update site access \(1\)/ }).click();
  await expect(card).toContainText('Site access updated: 1');
  const access = await page.evaluate(() => JSON.parse(localStorage.getItem('psu_users_v4') || '[]').find((u: { id: string }) => u.id === 'jw')?.assignedSites);
  expect(access).toEqual(['loc-68-sport-rechall', 'loc-bc-sport-rechall', 'loc-kk-sport-rechall']);
  noErrors();
});
