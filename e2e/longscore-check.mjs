// 长谱专项浏览器自检 / 演示：
// 100 万级位置载入不展开全曲、序号远距离跳页、顺序栏最多 100 行且跟随当前页、
// 不等长尾句徽标、同一小节不同遍的远距循环端点（未渲染）双向回绕、
// 刷新恢复原谱/页码/循环、超限新谱提示原因并保留旧状态。
//
// 用法：node e2e/longscore-check.mjs [baseURL]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:8099';
const SHOT_DIR = new URL('../selfcheck-screenshots/', import.meta.url).pathname;
mkdirSync(SHOT_DIR, { recursive: true });

const steps = [];
function check(name, cond, extra = '') {
  steps.push({ name, ok: !!cond, extra });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) process.exitCode = 1;
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PW_EXECUTABLE || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.on('pageerror', (err) => check('页面无未捕获异常', false, String(err)));
page.on('console', (msg) => {
  if (msg.type() === 'error') console.log('  [browser console.error]', msg.text());
});

const tid = (id) => page.getByTestId(id);
const pos = async () => (await tid('position-label').innerText()).replace(/\s+/g, ' ').trim();
const measureNo = async () => (await tid('current-measure-no').innerText()).trim();
const rowCount = async () => tid('seq-row').count();

const shot = async (name) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${SHOT_DIR}${name}`, fullPage: false });
};

const jump = async (n) => {
  await tid('jump-input').fill(String(n));
  await tid('jump-input').press('Enter');
};

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="stage"]');

  // ---- 载入内置 992,002 位置长谱 ----
  await tid('example-select').selectOption('longmarch');
  await page.waitForFunction(
    () => document.querySelector('[data-testid="position-label"]')?.textContent?.includes('992,002'),
    null,
    { timeout: 10000 },
  );
  check('长谱标题=万里长征', (await tid('score-title').innerText()).includes('万里长征'));
  check('初始位置 1 / 992,002', /1 \/ 992,002/.test(await pos()), await pos());
  check('顺序栏初始恰好渲染 100 行', (await rowCount()) === 100, `rows=${await rowCount()}`);
  check(
    '窗口从 data-index 0 开始',
    (await tid('sequence-list').getAttribute('data-window-start')) === '0',
  );
  await shot('12-long-initial.png');

  // ---- 非法序号：提示原因，不跳页 ----
  await jump('9999999');
  await page.waitForSelector('[data-testid="jump-error"]');
  check('越界序号提示 1–992,002', (await tid('jump-error').innerText()).includes('1–992,002'));
  check('越界后仍在第 1 页', /^演奏位置 1 \/ 992,002/.test(await pos()), await pos());

  // ---- 远距离跳页到第 500001 个位置 ----
  const t0 = Date.now();
  await jump('500001');
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="position-label"]')
        ?.textContent?.includes('500,001 / 992,002'),
    null,
    { timeout: 5000 },
  );
  const jumpMs = Date.now() - t0;
  check('输入序号远跳到 500,001 / 992,002', /500,001 \/ 992,002/.test(await pos()), await pos());
  check('远跳响应在 1s 内（惰性定位，不从头枚举）', jumpMs < 1000, `${jumpMs}ms`);
  check('远跳后顺序栏仍只渲染 100 行', (await rowCount()) === 100, `rows=${await rowCount()}`);
  check(
    '窗口以当前行为中心：start=499951',
    (await tid('sequence-list').getAttribute('data-window-start')) === '499951',
  );
  const currentDataIndex = await page
    .locator('[data-testid="seq-row"][data-current="true"]')
    .getAttribute('data-index');
  check('当前行 data-index=500000', currentDataIndex === '500000', currentDataIndex ?? 'null');
  check('该位置是第 101 小节', (await measureNo()) === '101');
  const badges = await tid('pass-badges').innerText();
  check('远距位置各层遍次正确（远景11 / 中景2 / 近景13 / 颗粒6）',
    badges.includes('远景段 · 第 11/20 遍') &&
      badges.includes('中景句 · 第 2/20 遍') &&
      badges.includes('近景组 · 第 13/20 遍') &&
      badges.includes('颗粒型') &&
      badges.includes('第 6/20 遍'),
    badges.replace(/\n/g, ' | '),
  );
  await shot('13-long-jump-500k.png');

  // ---- 不等长尾巴：第 8 位置=第1遍 1 小节短尾；第 992000 位置=第20遍 3 小节长尾中段 ----
  await jump('8');
  await page.waitForFunction(
    () => document.querySelector('[data-testid="current-measure-no"]')?.textContent?.trim() === '111',
  );
  check('#8 是短尾句小节 111', (await measureNo()) === '111');
  check(
    '#8 徽标=第一遍短尾句',
    (await tid('ending-badge').innerText()).includes('短尾句'),
    await tid('ending-badge').innerText().catch(() => '(无尾句徽标)'),
  );

  await jump('992000');
  await page.waitForFunction(
    () => document.querySelector('[data-testid="current-measure-no"]')?.textContent?.trim() === '122',
  );
  check('#992000 是长尾句第 2 小节 122', (await measureNo()) === '122');
  const endBadge = await tid('ending-badge').innerText();
  check('#992000 徽标=第二十遍三小节长尾句', endBadge.includes('长尾句（3 小节）'), endBadge);
  check('#992000 最内层为第 20/20 遍', (await tid('pass-badges').innerText()).includes('第 20/20 遍'));
  await shot('16-long-unequal-endings.png');

  // ---- 循环：同一小节 101 的两个不同遍，#2 与 #500001 ----
  await jump('2');
  await page.waitForFunction(
    () => document.querySelector('[data-testid="position-label"]')?.textContent?.includes('2 / 992,002'),
  );
  check('到 #2（第 101 小节，远景1中1近1颗粒1）', (await measureNo()) === '101');
  await tid('btn-mark-start').click();

  await jump('500001');
  await tid('btn-mark-end').click();
  const rangeText = (await tid('loop-range').innerText()).replace(/\s+/g, ' ');
  check('循环区间 #2 ↔ #500001 第101小节',
    rangeText.includes('#2') && rangeText.includes('#500001') && rangeText.includes('第101小节'),
    rangeText,
  );
  check('首端点行 data-index=1 未在 100 行窗口中渲染',
    (await page.locator('[data-testid="seq-row"][data-index="1"]').count()) === 0);
  check('尾端点行 data-index=500000 已渲染',
    (await page.locator('[data-testid="seq-row"][data-index="500000"]').count()) === 1);
  await shot('14-long-loop-marked.png');

  await tid('btn-next').click();
  check('尾后下一页跨越 50 万位置回绕到 #2', /2 \/ 992,002/.test(await pos()), await pos());
  check('回绕计数=1', (await tid('loop-laps').innerText()).includes('1'));
  await tid('btn-prev').click();
  check('首前上一页反向回绕到 #500001', /500,001 \/ 992,002/.test(await pos()), await pos());
  check('回绕计数=2', (await tid('loop-laps').innerText()).includes('2'));
  await shot('15-long-loop-wrap.png');

  // ---- 刷新：原谱 / 当前页 / 循环全部恢复（localStorage v1） ----
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="stage"]');
  check('刷新后仍是万里长征', (await tid('score-title').innerText()).includes('万里长征'));
  check('刷新后恢复当前页 #500001', /500,001 \/ 992,002/.test(await pos()), await pos());
  const restoredRange = (await tid('loop-range').innerText().catch(() => '')).replace(/\s+/g, ' ');
  check('刷新后恢复循环 #2↔#500001',
    restoredRange.includes('#2') && restoredRange.includes('#500001'),
    restoredRange || '(无 loop-range)',
  );
  // 恢复后回绕依然可用
  await tid('btn-next').click();
  check('恢复后尾->首回绕到 #2', /2 \/ 992,002/.test(await pos()), await pos());
  await shot('17-long-after-reload.png');

  // ---- 超限新谱：提示 100 万原因，原谱 / 页码 / 循环保留 ----
  await tid('btn-open-json').click();
  await page.waitForSelector('[data-testid="json-dialog"]');
  let over = { no: 1, notes: '1' };
  for (let d = 0; d < 5; d += 1) over = { type: 'repeat', times: 20, body: [over] };
  await tid('json-editor').fill(JSON.stringify({ title: '超限谱', body: [over] }));
  await tid('json-apply').click();
  await page.waitForSelector('[data-testid="json-error"]');
  const errText = await tid('json-error').innerText();
  check('超限错误说明 100 万上限', errText.includes('100 万'), errText.split('\n').slice(1, 3).join(' '));
  check('超限后对话框仍在', await tid('json-dialog').isVisible());
  check('超限后原谱保留', (await tid('score-title').innerText()).includes('万里长征'));
  check('超限后当前页保留 #2', /2 \/ 992,002/.test(await pos()), await pos());
  const keptRange = (await tid('loop-range').innerText()).replace(/\s+/g, ' ');
  check('超限后循环保留 #2↔#500001', keptRange.includes('#2') && keptRange.includes('#500001'), keptRange);
  await shot('18-overlimit-preserved.png');
  await tid('json-cancel').click();
} catch (err) {
  check('长谱浏览器流程未抛出异常', false, err?.stack?.split('\n').slice(0, 3).join(' | ') || String(err));
  await page.screenshot({ path: `${SHOT_DIR}error-long.png` }).catch(() => {});
} finally {
  await browser.close();
}

const failed = steps.filter((s) => !s.ok);
console.log(`\n长谱专项：总计 ${steps.length} 项检查，失败 ${failed.length} 项。`);
process.exit(failed.length ? 1 : 0);
