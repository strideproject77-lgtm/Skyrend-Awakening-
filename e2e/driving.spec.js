import { test, expect } from '@playwright/test';

async function start(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  await page.waitForFunction(() => window.__SHINKAI__, null, { timeout: 90_000 });
  const read = () => page.evaluate(() => window.__SHINKAI__.snapshot());
  return { errors, read };
}
const hold = async (page, key, until) => {
  await page.keyboard.down(key);
  await expect.poll(until, { timeout: 60_000 }).toBe(true);
  await page.keyboard.up(key);
};

test('drive with the real keyboard: accelerate, steer both ways, brake, reverse', async ({ page }, info) => {
  const { errors, read } = await start(page);
  await page.click('[data-act="drive"]');
  await hold(page, 'w', async () => (await read()).speedKmh > 40);
  const straight = await read();
  expect(straight.contacts).toBe(4);
  await hold(page, 'd', async () => (await read()).heading < straight.heading - 0.04);
  const right = await read();
  await hold(page, 'a', async () => (await read()).heading > right.heading + 0.04);
  await hold(page, 's', async () => (await read()).forwardSpeed < -2);
  expect((await read()).reversing).toBe(true);
  await page.screenshot({ path: info.outputPath('drive.png') });
  expect(errors).toEqual([]);
});

test('garage, settings and a race start', async ({ page }, info) => {
  const { errors, read } = await start(page);
  await page.click('[data-act="open"][data-arg="garage"]');
  await page.click('[data-act="tab"][data-arg="upgrades"]');
  await page.click('[data-act="upgrade"][data-arg="engine"]');
  expect((await read()).credits).toBeLessThan(40000);
  await page.screenshot({ path: info.outputPath('garage.png') });
  await page.click('[data-act="back"]');
  await page.click('[data-act="open"][data-arg="events"]');
  await page.click('[data-act="race"][data-arg="city-gp"]');
  await expect.poll(async () => (await read()).race?.countdown < 0, { timeout: 90_000 }).toBe(true);
  await hold(page, 'w', async () => (await read()).race.passed >= 1);
  await expect.poll(async () => Math.max(...(await read()).race.rivals), { timeout: 90_000 }).toBeGreaterThan(0);
  await page.screenshot({ path: info.outputPath('race.png') });
  expect(errors).toEqual([]);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  test('touch controls move the car', async ({ page }, info) => {
    const { errors, read } = await start(page);
    await page.tap('[data-act="drive"]');
    const gas = page.locator('[data-hold="throttle"]');
    await expect(gas).toBeVisible();
    // Real touch input through the browser, not a synthetic DOM event.
    const box = await gas.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    await expect.poll(async () => (await read()).speedKmh, { timeout: 60_000 }).toBeGreaterThan(20);
    await page.screenshot({ path: info.outputPath('phone.png') });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(errors).toEqual([]);
  });
});
