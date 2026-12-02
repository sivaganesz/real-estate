import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/** Signs in with the demo buttons on the login page, like a first-time visitor would. */
/** Opens a customer from the Leads list. Wide screens show them beside the list first. */
async function openLead(page: Page, name: RegExp) {
  await page.getByRole('link', { name }).first().click();
  const full = page.getByRole('link', { name: /full lead page/ });
  if (await full.isVisible().catch(() => false)) await full.click();
}

async function signIn(page: Page, who: 'Admin' | 'Sales manager' | 'Sales executive') {
  await page.goto('/login');
  await page.getByRole('button', { name: who, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Good (morning|afternoon|evening)|day./);
}

test.describe('sales executive', () => {
  test('starts the day on Today and works a new lead @phone', async ({ page }) => {
    await signIn(page, 'Sales executive');
    await expect(page.getByText('Your day')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your priorities' })).toBeVisible();
    // Executives don't load properties or manage settings.
    await expect(page.getByRole('link', { name: 'Settings' })).toHaveCount(0);

    // The phone run follows the desktop run on the same data, so open him via Leads.
    await page.goto('/leads?q=Vignesh');
    await openLead(page, /Vignesh Babu/);
    await expect(page.getByRole('heading', { name: 'Vignesh Babu' })).toBeVisible();
    await page.getByRole('group', { name: 'What to log' }).getByRole('button', { name: 'Call', exact: true }).click();
    await page.getByRole('button', { name: 'Interested', exact: true }).first().click();
    await page.getByPlaceholder(/What did you talk about/).fill('Wants a 2 BHK near Porur, budget 65 lakhs');
    await page.getByRole('button', { name: 'Log', exact: true }).click();
    // The phone run follows the desktop run on the same data, so this call may be the second one.
    await expect(page.getByText('Logged', { exact: true })).toBeVisible();
    await expect(page.getByText('Call · Interested').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Contacted, current stage' })).toBeVisible();
  });

  test('sees why properties fit a customer and sends two on WhatsApp', async ({ page }) => {
    await signIn(page, 'Sales executive');
    await page.goto('/leads?q=Irfan');
    await openLead(page, /Mohammed Irfan/);
    await page.getByRole('tab', { name: /Matches/ }).click();
    await expect(page.getByText('Strong fit').first()).toBeVisible();
    await expect(page.getByText(/within budget/).first()).toBeVisible();
    const boxes = page.getByRole('button', { name: 'Select' });
    await boxes.nth(0).click();
    await boxes.nth(1).click();
    await page.getByRole('button', { name: /Send to Mohammed/ }).click();
    await expect(page.locator('textarea').last()).toHaveValue(/Hi Mohammed, as discussed, here are 2 options/);
    await expect(page.getByRole('button', { name: 'Open WhatsApp' })).toBeVisible();
  });

  test('notes what happened from the lead preview', async ({ page }) => {
    await signIn(page, 'Sales executive');
    await page.goto('/leads?q=Irfan');
    await page.getByRole('link', { name: /Mohammed Irfan/ }).first().click();
    const preview = page.getByRole('complementary', { name: 'Mohammed Irfan, preview' });
    await expect(preview.getByText('Ready to buy')).toBeVisible();
    await expect(preview.getByText('Best matches')).toBeVisible();
    await preview.getByRole('textbox', { name: /What happened with Mohammed Irfan/ }).fill('Wants the brochure on WhatsApp tonight');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Saved to Mohammed’s timeline')).toBeVisible();
    await preview.getByRole('link', { name: /full lead page/ }).click();
    await expect(page.getByText('Wants the brochure on WhatsApp tonight').first()).toBeVisible();
  });

  test('books a meeting from the calendar', async ({ page }) => {
    await signIn(page, 'Sales executive');
    await page.goto('/calendar');
    await page.getByRole('button', { name: 'New appointment' }).click();
    await page.getByPlaceholder('Customer name or phone').fill('Usha');
    await page.getByRole('button', { name: /Usha Rani/ }).click();
    await page.getByRole('button', { name: 'Meeting', exact: true }).click();
    await page.getByPlaceholder(/What it’s about/).fill('Discuss Saravanampatti payment plan');
    await page.getByRole('button', { name: 'Tomorrow 5 pm' }).click();
    await page.getByRole('button', { name: 'Book it', exact: true }).click();
    await expect(page.getByText(/Meeting with Usha booked for Tomorrow/)).toBeVisible();
    // On a Sunday, tomorrow is in next week's grid.
    if (new Date().getDay() === 0) await page.getByRole('button', { name: 'Next week' }).click();
    await expect(page.getByText('Usha Rani').first()).toBeVisible();
  });

  test('can’t open someone else’s customer', async ({ page }) => {
    await signIn(page, 'Sales executive');
    await page.goto('/leads?q=Suresh');
    await expect(page.getByText(/No open leads match/)).toBeVisible();
  });
});

test.describe('sales manager', () => {
  test('adds a property by describing it, then publishes', async ({ page }) => {
    await signIn(page, 'Sales manager');
    await page.goto('/properties?add=1');
    await page.getByPlaceholder(/2 BHK flat for sale in Porur/).fill('3 BHK flat for sale in Kodambakkam, Chennai, 1350 sq.ft on the 4th floor, east facing, price 1.15 Cr, lift and car parking');
    await page.getByRole('button', { name: 'Fill the form' }).click();
    await expect(page.getByLabel(/Price/).first()).toHaveValue('11500000');
    await page.getByRole('button', { name: 'Save & publish' }).click();
    await expect(page.getByRole('heading', { name: /3 BHK Apartment in Kodambakkam/ })).toBeVisible();
    await expect(page.getByText('₹1.15 Cr').first()).toBeVisible();
    await expect(page.getByText('Available').first()).toBeVisible();
  });

  test('walks through a property’s tabs: price, matching buyers, history', async ({ page }) => {
    await signIn(page, 'Sales manager');
    await page.goto('/properties?q=2 BHK resale in Porur');
    await page.getByRole('link', { name: '2 BHK resale in Porur' }).first().click();
    await expect(page.getByRole('heading', { name: /2 BHK resale in Porur/ })).toBeVisible();
    await expect(page.getByText('Price check')).toBeVisible();
    await page.getByRole('tab', { name: /^Price/ }).click();
    await expect(page.getByText('Total for the buyer')).toBeVisible();
    await expect(page.getByText(/side by side/)).toBeVisible();
    await page.getByRole('tab', { name: /Matching customers/ }).click();
    await expect(page.getByText(/customers? fits? this property/)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Send to / }).first()).toBeVisible();
    await page.getByRole('tab', { name: /History/ }).click();
    await expect(page.getByRole('button', { name: /^All · / })).toBeVisible();
  });

  test('imports an owner’s messy sheet through the Check screen', async ({ page }) => {
    await signIn(page, 'Sales manager');
    await page.goto('/properties/import');
    await page.locator('input[type=file]').setInputFiles(path.resolve('docs/samples/owner-sheet-sri-balaji.xlsx'));
    await page.getByRole('button', { name: 'Read the file' }).click();
    await expect(page.getByText(/Skipped 3 lines above the headings/)).toBeVisible();
    await page.getByRole('button', { name: /Looks right/ }).click();
    await page.getByPlaceholder('e.g. Chennai').fill('Chennai');
    await page.getByRole('button', { name: 'Apply to all' }).click();
    await expect(page.getByRole('button', { name: /^Ready \d/ })).toBeVisible();
    await page.getByRole('button', { name: /^Import \d+ rows?$/ }).click();
    await expect(page.getByText('Import finished')).toBeVisible();
    await expect(page.getByText(/\d+ added/)).toBeVisible();
  });

  test('approves a discount waiting for them', async ({ page }) => {
    await signIn(page, 'Sales manager');
    // The Decisions tile; the headline above it says it too.
    await expect(page.getByText(/^\d+ waiting for you$/)).toBeVisible();
    await page.goto('/deals');
    await page.getByRole('button', { name: /Price approval/ }).click();
    await page.getByRole('button', { name: /^Approve ₹/ }).click();
    await expect(page.getByText('Agreed').first()).toBeVisible();
  });

  test('sees each deal’s step and what happens next', async ({ page }) => {
    await signIn(page, 'Sales manager');
    await page.goto('/deals');
    await expect(page.getByRole('heading', { name: 'Deals' })).toBeVisible();
    // The step tabs: "Price" holds the deals still agreeing a price, each saying what happens next.
    const price = page.getByRole('tab', { name: /Price/ });
    await price.click();
    await expect(price).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText(/1 · Agree the price/).first()).toBeVisible();
    await expect(page.getByText(/Your move:/).first()).toBeVisible();
  });

  test('moves a lead on the pipeline by menu or by drag, and is asked for what is missing', async ({ page }) => {
    await signIn(page, 'Sales manager');
    await page.goto('/leads?view=board');
    await expect(page.getByRole('heading', { name: 'How leads flow' })).toBeVisible();
    await page.getByLabel('Move Revathi Shankar to another stage').selectOption('contacted');
    await expect(page.getByText('Log the first conversation before moving on')).toBeVisible();
    await page.keyboard.press('Escape');
    // A real, slow drag: HTML5 drag-and-drop needs the mouse to travel.
    await page.locator('article', { hasText: 'Revathi Shankar' }).scrollIntoViewIfNeeded();
    await page.getByRole('region', { name: /^New,/ }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const card = (await page.locator('article', { hasText: 'Revathi Shankar' }).boundingBox())!;
    const lane = (await page.getByRole('region', { name: /^Contacted,/ }).boundingBox())!;
    await page.mouse.move(card.x + 40, card.y + 70);
    await page.mouse.down();
    await page.mouse.move(card.x + 60, card.y + 90, { steps: 5 });
    await page.mouse.move(lane.x + lane.width / 2, lane.y + 60, { steps: 20 });
    await page.mouse.up();
    await expect(page.getByText('Log the first conversation before moving on')).toBeVisible();
    await page.keyboard.press('Escape');

    // While dragging, the drop bar offers "Close as lost", which asks why.
    await page.mouse.move(card.x + 40, card.y + 70);
    await page.mouse.down();
    await page.mouse.move(card.x + 60, card.y + 90, { steps: 5 });
    const bar = (await page.locator('[data-drop="lost"]').boundingBox())!;
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2, { steps: 20 });
    await page.mouse.up();
    await expect(page.getByRole('heading', { name: 'Close Revathi Shankar as lost' })).toBeVisible();
  });

  test('moves a lead from the Leads table with the row’s Move menu', async ({ page }) => {
    await signIn(page, 'Sales manager');
    await page.goto('/leads');
    const row = page.locator('tbody tr', { hasText: 'Revathi Shankar' });
    await row.hover();
    await row.getByRole('button', { name: /Move to/ }).click();
    const menu = page.getByRole('dialog', { name: 'Move Revathi Shankar to another stage' });
    await expect(menu.getByRole('button', { name: 'New' })).toBeDisabled();
    await menu.getByRole('button', { name: 'Contacted' }).click();
    await expect(page.getByText('Log the first conversation before moving on')).toBeVisible();
    await page.keyboard.press('Escape');
    // Lost asks why, like everywhere else.
    await row.hover();
    await row.getByRole('button', { name: /Move to/ }).click();
    await page.getByRole('dialog', { name: 'Move Revathi Shankar to another stage' }).getByRole('button', { name: 'Lost' }).click();
    await expect(page.getByRole('heading', { name: 'Close Revathi Shankar as lost' })).toBeVisible();
  });

  test('switches the Pipeline to a table and moves a lead from a row', async ({ page }) => {
    await signIn(page, 'Sales manager');
    await page.goto('/leads?view=board');
    await page.getByRole('button', { name: 'Table' }).click();
    await expect(page).toHaveURL(/board=table/);
    const table = page.getByRole('region', { name: 'Pipeline as a table' });
    await expect(table.getByRole('columnheader', { name: 'Client' })).toBeVisible();
    // The focus chips filter the table too.
    await page.getByRole('button', { name: /^Stuck/ }).click();
    await expect(table.locator('tbody tr', { hasText: 'Prakash Raj' })).toHaveCount(0);
    await page.getByRole('button', { name: /^All/ }).click();
    // The stage filter (Table view only) narrows the rows to one stage.
    await page.getByLabel('Filter by stage').selectOption('qualified');
    await expect(page).toHaveURL(/stage=qualified/);
    await expect(table.locator('tbody tr', { hasText: 'Revathi Shankar' })).toHaveCount(0);
    await expect(table.locator('tbody tr', { hasText: 'Mohammed Irfan' })).toHaveCount(1);
    await page.getByLabel('Filter by stage').selectOption('');
    const row = table.locator('tbody tr', { hasText: 'Revathi Shankar' });
    await row.hover();
    await row.getByRole('button', { name: /Move to/ }).click();
    await page.getByRole('dialog', { name: 'Move Revathi Shankar to another stage' }).getByRole('button', { name: 'Contacted' }).click();
    await expect(page.getByText('Log the first conversation before moving on')).toBeVisible();
    await page.keyboard.press('Escape');
    // Back to the Board: the lanes return.
    await page.getByRole('button', { name: 'Board', exact: true }).click();
    await expect(page.getByRole('region', { name: /^New,/ })).toBeVisible();
  });

  test('drags nothing: moving a lead without evidence asks for it', async ({ page }) => {
    await signIn(page, 'Sales manager');
    await page.goto('/leads?q=Revathi');
    await openLead(page, /Revathi Shankar/);
    await page.getByRole('button', { name: 'Move to Contacted' }).click();
    await expect(page.getByText('Log the first conversation before moving on')).toBeVisible();
  });
});

test.describe('assistant (offline mode)', () => {
  test('answers business questions with the records behind them @phone', async ({ page }) => {
    await signIn(page, 'Sales manager');
    // Managers have the top navbar: "Ask anything" on desktop, the Assistant button on phones.
    await page.getByRole('button', { name: /^(Assistant|Ask anything)$/ }).filter({ visible: true }).first().click();
    const box = page.getByPlaceholder('Ask, search or tell me what to do…');
    await box.fill('Which projects have low inventory movement?');
    await box.press('Enter');
    await expect(page.getByText(/Palm Grove Villas/).first()).toBeVisible();
    await box.fill('Find 2 BHK apartments under 70 lakhs in Porur');
    await box.press('Enter');
    await expect(page.getByText(/^Found \d+/)).toBeVisible();
  });
});

test.describe('assistant page', () => {
  test('asks from the full page and keeps the chat', async ({ page }) => {
    await signIn(page, 'Sales executive');
    await page.getByRole('link', { name: 'AI Assistant' }).click();
    await expect(page.getByText(/How can I help with your/)).toBeVisible();
    await page.getByRole('button', { name: 'Leads needing attention' }).click();
    await expect(page.getByText('Which of my leads need attention today?')).toBeVisible();
    // The answer lists her leads as links. Which ones depends on the day and on earlier journeys,
    // so remember the first and check the same one comes back with the saved chat.
    const firstLead = page.locator('main a[href^="/leads/"]').first();
    await expect(firstLead).toBeVisible({ timeout: 15_000 });
    const name = (await firstLead.locator('span').first().innerText()).trim();
    await page.getByRole('button', { name: 'New chat' }).click();
    await expect(page.getByText(/How can I help with your/)).toBeVisible();
    await page.getByRole('button', { name: 'Past chats' }).click();
    await page.getByRole('button', { name: /^Which of my leads need attention today/ }).click();
    await expect(page.locator('main a[href^="/leads/"]', { hasText: name }).first()).toBeVisible();
  });
});

test('buyer share page shows no internal notes', async ({ page, request }) => {
  const login = await request.post('/api/auth/login', { data: { email: 'manager@estate.test', password: 'demo1234' } });
  expect(login.ok()).toBeTruthy();
  const list = await (await request.get('/api/properties?q=Uthandi&smart=false')).json();
  const id = list.items[0].id as string;
  await request.patch(`/api/properties/${id}`, { data: { price: 21000000, details: { landArea: 2400 } } });
  await request.post(`/api/properties/${id}/listing`, { data: { to: 'live' } });
  const share = await (await request.post(`/api/properties/${id}/share`)).json();
  await page.goto(share.path);
  await expect(page.getByText('₹2.1 Cr')).toBeVisible();
  await expect(page.getByText(/call after 6 pm/)).toHaveCount(0);
});

test.describe('projects', () => {
  test('creates a plotted layout in the wizard and publishes it', async ({ page }) => {
    await signIn(page, 'Sales manager');
    await page.goto('/projects/new');
    await page.getByRole('button', { name: /Plotted layout/ }).click();
    await page.getByLabel('Project name *').fill('Lake View Plots');
    await page.getByLabel('City *').fill('Chennai');
    await page.getByLabel('Locality *').fill('Vandalur');
    await page.getByRole('button', { name: 'Ready for registration' }).click();
    await page.getByRole('button', { name: /Next: blocks & plots/ }).click();
    await page.getByRole('button', { name: 'Add block' }).click();
    await page.getByLabel('Base rate (₹ per sq.ft)').fill('2800');
    await expect(page.getByText('10 plots')).toBeVisible();
    await expect(page.getByText(/Every plot: ₹33.6 L – ₹35.28 L/)).toBeVisible();
    await page.getByRole('button', { name: 'Publish project' }).click();
    await expect(page.getByRole('heading', { name: 'Lake View Plots' })).toBeVisible();
    await expect(page.getByText('All plots')).toBeVisible();
    await page.getByRole('button', { name: 'Master plan' }).click();
    await expect(page.getByText('40 FT MAIN ROAD')).toBeVisible();
  });

  test('starts a deal by clicking a unit on the layout', async ({ page }) => {
    await signIn(page, 'Sales manager');
    await page.goto('/properties?tab=projects');
    await page.getByRole('link', { name: 'Green Meadows' }).click();
    await page.getByRole('button', { name: /^A503/ }).click();
    await page.getByRole('button', { name: 'Start a deal for a customer' }).click();
    await page.getByPlaceholder('Customer name or phone').fill('Irfan');
    await page.getByRole('button', { name: /Mohammed Irfan/ }).click();
    await page.getByRole('button', { name: 'Start negotiation' }).click();
    await expect(page.getByText('Negotiating').first()).toBeVisible();
    await expect(page.getByText(/Customer: Mohammed Irfan/)).toBeVisible();
  });
});

test.describe('end-to-end demo journey', () => {
  test('new lead → manager assigns from Today → top of Your priorities → visit outcome → Negotiation → booking → Latest bookings', async ({ browser }) => {
    test.setTimeout(180_000);
    const stamp = String(Date.now()).slice(-5);
    const name = `Kiran Demo${stamp}`;
    const phone = `98${stamp}321`.slice(0, 10);

    // 1. A new lead comes in, left without an owner.
    const manager = await browser.newPage();
    await signIn(manager, 'Sales manager');
    await manager.getByRole('button', { name: 'New lead' }).first().click();
    await manager.getByTestId('lead-phone').fill(phone);
    await manager.getByTestId('lead-name').fill(name);
    await manager.getByTestId('lead-source').getByRole('button', { name: 'Phone call' }).click();
    await manager.getByTestId('lead-save').click();
    await expect(manager).toHaveURL(/\/leads\//);

    // 2. The manager assigns it from the queue on Today.
    await manager.goto('/');
    await expect(manager.getByText('Waiting for an owner')).toBeVisible();
    await manager.getByRole('button', { name: `Choose who gets ${name}` }).click();
    await manager.getByRole('menuitem', { name: /Priya Sundar/ }).click();
    await expect(manager.getByText(/Kiran assigned to Priya/)).toBeVisible();
    const lead = (await (await manager.request.get(`/api/leads?q=${encodeURIComponent(name)}`)).json()).items[0];
    expect(lead.ownerName).toBe('Priya Sundar');

    // 3. The executive sees it first in Your priorities, not called yet.
    const exec = await browser.newPage();
    await signIn(exec, 'Sales executive');
    const firstRow = exec.getByTestId('priority-row').first();
    await expect(firstRow).toContainText(name);
    await expect(firstRow).toContainText('Not called yet');

    // 4. Call and qualify.
    await firstRow.getByRole('link', { name, exact: true }).click();
    await expect(exec.getByRole('heading', { name })).toBeVisible();
    await exec.getByRole('group', { name: 'What to log' }).getByRole('button', { name: 'Call', exact: true }).click();
    await exec.getByRole('button', { name: 'Interested', exact: true }).first().click();
    await exec.getByPlaceholder(/What did you talk about/).fill('Wants a 3 BHK in Chennai, up to 90 lakhs');
    await exec.getByRole('button', { name: 'Log', exact: true }).click();
    await expect(exec.getByText('Logged', { exact: true })).toBeVisible();
    // Setup through the API: the requirement, and a short site visit that has just ended
    // (a browser test can't wait for time to pass).
    expect((await exec.request.patch(`/api/leads/${lead.id}`, { data: { requirement: { types: ['apartment'], city: 'Chennai', budgetMax: 9_000_000, bedrooms: 3 } } })).ok()).toBe(true);
    const property = (await (await exec.request.get('/api/properties?availability=available&limit=1')).json()).items[0];
    const visit = await exec.request.post('/api/activities', {
      data: { leadId: lead.id, type: 'site_visit', scheduledAt: new Date(Date.now() - 14 * 60_000).toISOString(), durationMin: 5, propertyIds: [property.id], force: true },
    });
    expect(visit.ok()).toBe(true);

    // 5. Time has passed: the lead page asks for the outcome.
    await exec.reload();
    await expect(exec.getByText(/Record the outcome of the/)).toBeVisible();
    await exec.getByRole('button', { name: 'Record outcome' }).first().click();
    await exec.getByRole('button', { name: 'Very interested', exact: true }).click();
    await exec.getByRole('button', { name: 'Save', exact: true }).click();

    // 6. A good visit suggests the next stage; the property gate still applies.
    await exec.getByRole('button', { name: 'Move to Negotiation' }).click();
    const pick = exec.getByRole('dialog').getByRole('button').filter({ hasText: property.title });
    if (await pick.first().isVisible({ timeout: 3_000 }).catch(() => false)) await pick.first().click();
    await expect(exec.getByRole('button', { name: 'Negotiation, current stage' })).toBeVisible();

    // 7. Moving the card to Booked on the board opens the deal instead of a dead end.
    await exec.goto('/leads?view=board');
    await exec.getByLabel(`Move ${name} to another stage`).selectOption('booked');
    await exec.getByRole('button', { name: 'Open the deal' }).click();
    await expect(exec.getByText(property.title).last()).toBeVisible();

    // 8. The booking itself (Deals flow, unchanged): agree the price, send the booking, the manager confirms.
    const deal = (await (await exec.request.get(`/api/deals?lead=${lead.id}`)).json()).items[0];
    expect((await exec.request.post(`/api/deals/${deal.id}/price`, { data: { price: deal.listPrice } })).ok()).toBe(true);
    expect((await exec.request.post(`/api/deals/${deal.id}/booking-request`, { data: { amount: 200_000, mode: 'Cheque' } })).ok()).toBe(true);
    expect((await manager.request.post(`/api/deals/${deal.id}/book`, { data: {} })).ok()).toBe(true);

    // 9. Manager and admin see it in Latest bookings on Today.
    await manager.goto('/');
    await expect(manager.getByText('Latest bookings')).toBeVisible();
    await expect(manager.getByRole('link', { name: new RegExp(name) })).toBeVisible();
    const admin = await browser.newPage();
    await signIn(admin, 'Admin');
    await expect(admin.getByText('Latest bookings')).toBeVisible();
    await expect(admin.getByRole('link', { name: new RegExp(name) })).toBeVisible();
  });
});
