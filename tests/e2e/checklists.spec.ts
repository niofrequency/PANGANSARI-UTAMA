import { test, expect } from '@playwright/test';
import { U, seed, signInAs, failOnPageErrors, openOpsLogs } from './helpers';

const tech = U('tech', 'Tono', 'Teknisi', 'FOOD_SAFETY_TECHNICIAN');
const sup = U('sup', 'Fajar', 'Pengawas', 'FOOD_SAFETY_SUPERVISOR');
const mgr = U('mgr', 'Fina', 'Manajer', 'FOOD_SAFETY_MANAGER');
const users = [tech, sup, mgr];

const templates = (page: import('@playwright/test').Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('psu_checklist_templates_v1') || '[]'));
const logs = (page: import('@playwright/test').Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('psu_submissions_v4') || '[]'));

test('manager drafts a checklist with the assistant, technician fills it, supervisor sees it to check', async ({ page }) => {
  const noErrors = failOnPageErrors(page);
  await seed(page, { users, as: mgr });
  await page.locator('nav button[title="Checklists"]').first().click();
  await page.getByRole('button', { name: /New checklist/ }).first().click();

  // Demo mode: the assistant returns a sample draft.
  await page.getByRole('textbox', { name: /Draft with the assistant/ }).fill('Kitchen closing: fridges, gas, floors');
  await page.getByRole('button', { name: /Draft it/ }).click();
  await expect(page.getByText(/Draft ready/).first()).toBeVisible();
  await expect(page.locator('#cl-title')).toHaveValue('Kitchen closing checklist');
  const itemCount = await page.locator('[data-testid=checklist-item]').count();
  expect(itemCount).toBeGreaterThan(3);

  // Nothing is published until who and where are set.
  await page.getByRole('button', { name: /^Publish$/ }).click();
  await expect(page.getByText('Choose who fills it.')).toBeVisible();
  await page.getByRole('button', { name: 'FS Technician' }).click();
  await page.getByRole('button', { name: /^Publish$/ }).click();
  await expect(page.getByText('Checklist published')).toBeVisible();
  const [tpl] = await templates(page);
  expect(tpl).toMatchObject({ title: 'Kitchen closing checklist', active: true, aiDrafted: true, fillerRoles: ['FOOD_SAFETY_TECHNICIAN'] });

  // The technician sees it and fills it in.
  await signInAs(page, tech);
  const mine = page.getByTestId('my-checklists').first();
  await expect(mine.getByText('Kitchen closing checklist')).toBeVisible();
  await mine.getByText('Kitchen closing checklist').click();
  const form = page.getByTestId('checklist-fill');
  await form.getByRole('button', { name: 'Submit' }).click();
  await expect(page.getByText(/Answer every required item/).first()).toBeVisible();
  await form.getByRole('textbox', { name: 'Chiller temperature' }).fill('9');
  await expect(form.getByText(/Outside the limit/)).toBeVisible();
  await form.getByRole('textbox', { name: 'Freezer temperature' }).fill('-20');
  for (const b of await form.getByRole('button', { name: 'Yes', exact: true }).all()) await b.click();
  // The photo item is required: attach one.
  await form.locator('input[type=file]').first().setInputFiles({ name: 'p.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
  await expect(form.locator('img').first()).toBeVisible();
  await form.getByRole('button', { name: 'Submit' }).click();
  await expect(page.getByText('Checklist sent for review')).toBeVisible();
  const [log] = (await logs(page)).filter((s: { type: string }) => s.type === 'CUSTOM_CHECKLIST');
  expect(log).toMatchObject({ status: 'PENDING', userId: 'tech', meta: { outOfRange: true, checklist: { templateId: tpl.id } } });

  // The supervisor gets it in the review queue, under its own name.
  await signInAs(page, sup);
  await openOpsLogs(page);
  await expect(page.locator('text=Kitchen closing checklist >> visible=true').first()).toBeVisible();
  noErrors();
});

test('frontline staff see no Checklists section until one is published for them', async ({ page }) => {
  await seed(page, { users, as: tech });
  await expect(page.getByTestId('my-checklists')).toHaveCount(0);
  await signInAs(page, sup);
  await expect(page.locator('nav button[title="Checklists"]')).toHaveCount(0);
});
