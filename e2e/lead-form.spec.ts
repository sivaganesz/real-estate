import { expect, test, type Page } from '@playwright/test';

/** The 3-step Add lead form: by hand through every step, and filled from a pasted enquiry (offline AI rules). */

async function signIn(page: Page, who: 'Sales manager' | 'Sales executive') {
  await page.goto('/login');
  await page.getByRole('button', { name: who, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Good (morning|afternoon|evening)|day./);
}

/** A name and number no other run has used (the desktop and phone runs share one database). Letters only, so the paste rules read it as a name. */
function fresh() {
  const n = Date.now() % 100_000;
  const letters = String(n)
    .split('')
    .map((d) => 'abcdefghij'[Number(d)])
    .join('');
  return { word: letters.charAt(0).toUpperCase() + letters.slice(1), phone: `97${String(n).padStart(5, '0')}321` };
}

test('an executive adds a lead by hand through the three steps', async ({ page }) => {
  const { word, phone } = fresh();
  const name = `Lalitha ${word}`;
  await signIn(page, 'Sales executive');
  await page.goto('/leads');
  await page.getByRole('button', { name: 'New lead' }).first().click();
  const sheet = page.getByRole('navigation', { name: 'Steps' });
  await expect(sheet.getByRole('button', { name: /1\. Who/ })).toHaveAttribute('aria-current', 'step');

  // Save with nothing filled: clear errors on step 1.
  await page.getByTestId('lead-save').click();
  await expect(page.getByText('Enter the customer’s name.')).toBeVisible();
  await expect(page.getByText('Choose where the lead came from.')).toBeVisible();

  // Step 1: who.
  await page.getByTestId('lead-name').fill(name);
  await page.getByTestId('lead-phone').fill(phone);
  await page.getByTestId('lead-source').getByRole('button', { name: 'Walk-in' }).click();
  await expect(page.getByText('Enter the customer’s name.')).toHaveCount(0);
  await page.getByTestId('lead-next').click();

  // Step 2: what they want.
  await expect(sheet.getByRole('button', { name: /2\. What they want/ })).toHaveAttribute('aria-current', 'step');
  await page.getByTestId('lead-types').getByRole('button', { name: 'Apartment' }).click();
  await page.getByTestId('lead-bhk').getByRole('button', { name: '2 BHK' }).click();
  await page.getByTestId('lead-locality').fill('Porur');
  await page.getByTestId('lead-locality').press('Enter');
  await expect(page.getByRole('button', { name: 'Remove Porur' })).toBeVisible();
  await page.getByTestId('lead-next').click();

  // Step 3: budget and readiness; the starting lead score fills in.
  await page.getByLabel('Budget from').fill('60');
  await page.getByLabel('Budget up to').fill('70');
  await page.getByTestId('lead-timeline').getByRole('button', { name: /3 months/ }).click();
  await page.getByTestId('lead-financing').getByRole('button', { name: 'Needs a loan' }).click();
  await expect(page.getByTestId('lead-score-preview')).toContainText('✓ Budget');
  await page.getByTestId('lead-save').click();

  // The new lead's page opens, and the lead is in Leads and on Today.
  await expect(page).toHaveURL(/\/leads\/[0-9a-f]{24}$/);
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await page.goto(`/leads?q=${encodeURIComponent(word)}`);
  await expect(page.getByRole('link', { name: new RegExp(name) }).first()).toBeVisible();
  await page.goto('/');
  await expect(page.getByText(name).first()).toBeVisible();
});

test('a manager adds a lead from a pasted enquiry, via the full page @phone', async ({ page }) => {
  const { word, phone } = fresh();
  const name = `Meena ${word}`;
  await signIn(page, 'Sales manager');
  await page.goto('/leads');
  await page.getByRole('button', { name: 'New lead' }).first().click();
  await page.getByTestId('lead-paste').fill(`Hi, this is ${name}, ${phone}. Saw your ad on 99acres. Looking for a 3 BHK apartment in Porur, budget 80-95 lakhs, home loan, want to move in 3 months.`);
  await page.getByRole('button', { name: 'Fill the form' }).click();
  await expect(page.getByTestId('lead-name')).toHaveValue(name);
  await expect(page.getByTestId('lead-phone')).toHaveValue(phone);
  await expect(page.getByTestId('lead-source').getByRole('button', { name: 'Property portal' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/Filled \d+ fields/)).toBeVisible();

  // Check step 2, then carry everything to the full page and save from there.
  await page.getByTestId('lead-next').click();
  await expect(page.getByTestId('lead-bhk').getByRole('button', { name: '3 BHK' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('lead-open-page').click();
  await expect(page).toHaveURL(/\/leads\/new$/);
  await expect(page.getByRole('button', { name: /2\. What they want/ })).toHaveAttribute('aria-current', 'step');
  await page.getByRole('button', { name: /1\. Who/ }).click();
  await expect(page.getByTestId('lead-name')).toHaveValue(name);
  await page.getByTestId('lead-save').click();

  await expect(page).toHaveURL(/\/leads\/[0-9a-f]{24}$/);
  await expect(page.getByRole('heading', { name })).toBeVisible();
  // Left without an owner, it waits in the manager's queue on Today.
  await page.goto('/');
  await expect(page.getByText('Waiting for an owner')).toBeVisible();
  await expect(page.getByText(name).first()).toBeVisible();
});
