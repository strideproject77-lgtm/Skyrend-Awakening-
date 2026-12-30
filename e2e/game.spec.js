import { test, expect } from '@playwright/test';

// Loads the production build, waits for the game to report ready and collects page errors.
async function start(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/GL Driver|queueSerial/.test(m.text())) errors.push(m.text()); });
  await page.goto('./');
  await page.waitForFunction(() => window.__SHINKAI__ && window.__SHINKAI__.loadMs > 0, null, { timeout: 180_000 });
  const read = () => page.evaluate(() => window.__SHINKAI__.snapshot());
  return { errors, read };
}

// Holds a key until the polled condition holds (software rendering runs in slow motion).
async function hold(page, key, until, timeout = 90_000) {
  await page.keyboard.down(key);
  try { await expect.poll(until, { timeout }).toBe(true); } finally { await page.keyboard.up(key); }
}

test('boots to the title screen on the WebGL2 backend without errors', async ({ page }, info) => {
  const { errors, read } = await start(page);
  await expect(page.locator('#title')).toBeVisible();
  const s = await read();
  expect(s.backend).toBe('webgl2');
  expect(s.vehicle).toBe('hayate-kiri');
  expect(s.screen).toBe('title');
  await page.screenshot({ path: info.outputPath('title.png') });
  expect(errors).toEqual([]);
});

test('keyboard driving: accelerate, steer both ways, handbrake slide, reverse, reset', async ({ page }, info) => {
  const { errors, read } = await start(page);
  await page.click('[data-act="drive"]');
  await expect(page.locator('#title')).toBeHidden();
  await hold(page, 'w', async () => (await read()).speedKmh > 40);
  const straight = await read();
  expect(straight.contacts).toBe(4);
  expect(straight.input.throttle).toBe(1);
  await hold(page, 'd', async () => (await read()).steerAngle < -0.02);
  const right = await read();
  await hold(page, 'a', async () => (await read()).steerAngle > 0.02);
  // Handbrake at speed: the rear tyres must slide, not just slow the car down.
  await page.keyboard.down(' ');
  await expect.poll(async () => (await read()).slide, { timeout: 60_000 }).toBeGreaterThan(0.15);
  await page.keyboard.up(' ');
  await page.screenshot({ path: info.outputPath('drive.png') });
  // Brake to a stop, keep holding: automatic reverse engages.
  await hold(page, 's', async () => { const s = await read(); return s.forwardSpeed < -1 && s.reversing; }, 120_000);
  expect((await read()).reversing).toBe(true);
  // Reset puts the car back on the road, stationary and upright.
  await page.keyboard.press('r');
  await expect.poll(async () => Math.round((await read()).speedKmh)).toBe(0);
  expect((await read()).up).toBeGreaterThan(0.95);
  expect(errors).toEqual([]);
});

test('cameras, pause/resume and the stats overlay respond to the keyboard', async ({ page }, info) => {
  const { errors, read } = await start(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('#title')).toBeHidden();
  const first = (await read()).camera;
  await page.keyboard.press('c');
  await expect.poll(async () => (await read()).camera).not.toBe(first);
  for (const mode of ['far', 'hood', 'cockpit', 'bumper', 'cinematic']) {
    await page.keyboard.press('c');
    await expect.poll(async () => (await read()).camera).toBe(mode);
    await page.screenshot({ path: info.outputPath(`camera-${mode}.png`) });
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause')).toBeVisible();
  expect((await read()).paused).toBe(true);
  await page.click('[data-act="resume"]');
  await expect(page.locator('#pause')).toBeHidden();
  expect((await read()).paused).toBe(false);
  await page.keyboard.press('F3');
  await expect(page.locator('#stats')).toBeVisible();
  await expect(page.locator('#stats')).toContainText('webgl2');
  expect(errors).toEqual([]);
});

test('deep link selects a car and paints it', async ({ page }) => {
  const { errors, read } = await start(page);
  await page.goto('./?car=aetherion-v12-rs');
  await page.waitForFunction(() => window.__SHINKAI__ && window.__SHINKAI__.snapshot().vehicle === 'aetherion-v12-rs', null, { timeout: 180_000 });
  expect((await read()).vehicle).toBe('aetherion-v12-rs');
  expect(errors).toEqual([]);
});

test.describe('phone', () => {
  test.use({ ...({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' }) });

  test('landscape phone: touch wheel and pedals drive the car', async ({ page }, info) => {
    const { errors, read } = await start(page);
    await page.tap('[data-act="drive"]');
    await expect(page.locator('#touch')).toBeVisible();
    // Hold the throttle pedal with a pointer event (a real finger hold).
    await page.evaluate(() => document.querySelector('[data-hold="throttle"]').dispatchEvent(new PointerEvent('pointerdown', { pointerId: 7, bubbles: true })));
    await expect.poll(async () => (await read()).speedKmh, { timeout: 90_000 }).toBeGreaterThan(15);
    expect((await read()).input.throttle).toBe(1);
    // Drag the wheel to the right: steering input goes positive.
    await page.evaluate(() => {
      const w = document.querySelector('#touch-wheel'); const r = w.getBoundingClientRect();
      const ev = (type, x) => w.dispatchEvent(new PointerEvent(type, { pointerId: 3, clientX: x, clientY: r.top + r.height / 2, bubbles: true }));
      ev('pointerdown', r.left + r.width / 2); ev('pointermove', r.left + r.width / 2 + r.width * 0.3);
    });
    await expect.poll(async () => (await read()).input.steer).toBeGreaterThan(0.3);
    await page.screenshot({ path: info.outputPath('phone-landscape.png') });
    await page.evaluate(() => document.querySelector('[data-hold="throttle"]').dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, bubbles: true })));
    expect(errors).toEqual([]);
  });

  test('portrait phone: the layout reflows and stays playable', async ({ page }, info) => {
    test.slow();
    const { errors } = await start(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.tap('[data-act="drive"]');
    await expect(page.locator('#touch')).toBeVisible();
    const speedBox = await page.locator('#speed').boundingBox();
    expect(speedBox).not.toBeNull();
    expect(speedBox.x + speedBox.width).toBeLessThanOrEqual(390);
    await page.screenshot({ path: info.outputPath('phone-portrait.png') });
    expect(errors).toEqual([]);
  });
});
