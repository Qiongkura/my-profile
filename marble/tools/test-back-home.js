/* 结算页 / 暂停页的「返回主界面」回归测试
 *
 * 玩家反馈:挑战结束后只有「再来一局」,回不去主界面,只能杀进程。
 * 顶部那个小房子图标太不起眼,不能算出口。
 *
 *   A. 结算页(常规):必须有返回主界面按钮,且真的能回菜单
 *   B. 结算页(每日挑战):同样要有
 *   C. 结算页所有按钮不重叠、不超出卡片、不超出屏幕
 *   D. 暂停页:必须有返回主界面,且能回菜单
 *   E. 暂停页按钮与音量滑条不重叠
 *   F. 最小屏高(H=1200)下暂停卡片完整可见
 *
 * 用法: node tools/test-back-home.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DIR = require('./test-target').DIR;
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

function makeCanvas(w, h) {
  const c = { width: w, height: h, style: {} };
  c.getContext = () => new Proxy({}, {
    get(t, k) {
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() { } });
      if (k === 'canvas') return { width: w, height: h };
      return () => { };
    },
    set(t, k, v) { t[k] = v; return true; }
  });
  c.requestAnimationFrame = () => 0;
  c.addEventListener = () => { };
  c.removeEventListener = () => { };
  c.toTempFilePathSync = () => '';
  return c;
}

function boot(H) {
  let first = true;
  const storage = {};
  const sandbox = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() } };
  sandbox.wx = {
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 375 * H / 750, pixelRatio: 2, statusBarHeight: 20 }),
    getMenuButtonBoundingClientRect: () => ({ top: 48, bottom: 80, height: 32, width: 87, left: 281, right: 368 }),
    createCanvas: () => { if (first) { first = false; return makeCanvas(2, 2); } return makeCanvas(256, 256); },
    createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64 }),
    getStorageSync: k => (storage[k] !== undefined ? storage[k] : ''),
    setStorageSync: (k, v) => { storage[k] = v; },
    onTouchStart: () => { }, onTouchMove: () => { }, onTouchEnd: () => { }, onTouchCancel: () => { },
    onHide: () => { }, onShow: () => { },
    onAudioInterruptionBegin: () => { }, onAudioInterruptionEnd: () => { },
    onWindowResize: () => { },
    getUpdateManager: () => ({ onUpdateReady() { }, applyUpdate() { } }),
    createInnerAudioContext: () => ({
      play() { }, pause() { }, stop() { }, destroy() { }, onError() { }, onEnded() { },
      onCanplay() { }, src: '', loop: false, volume: 1
    }),
    loadSubpackage: o => { if (o && o.success) o.success(); return { onProgress() { }, then() { } }; },
    setUserCloudStorage: () => { },
    getOpenDataContext: () => ({ canvas: makeCanvas(600, 520), postMessage() { } }),
    getLaunchOptionsSync: () => ({ scene: 1001 }),
    shareAppMessage: () => { }
  };
  sandbox.GameGlobal = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  const loaded = {};
  sandbox.require = rel => {
    const abs = path.resolve(DIR, rel);
    if (loaded[abs]) return;
    loaded[abs] = true;
    vm.runInContext(fs.readFileSync(abs, 'utf8'), ctx, { filename: abs });
  };
  vm.runInContext(fs.readFileSync(path.join(DIR, 'game.js'), 'utf8'), ctx, { filename: 'game.js' });
  return sandbox.MG.__game;
}

/* 顶部图标簇(音效/音乐/主页)是圆形小图标,也在 frameButtons 里,
 * 它们本来就横向排一行(y 相同)。布局检查必须把它们排除掉,
 * 否则会把"同一行的三个图标"误判成重叠。 */
function bottomButtons(g) {
  const rowY = g.iconRowY;
  return g.frameButtons.filter(b => Math.abs(b.y + b.h / 2 - rowY) > 8);
}

/* ---- A. 结算页常规:有返回主界面且能回菜单 ---- */
{
  const g = boot(1334);
  g.startGame();
  g.bank = 0;
  g.launched = 3;
  g.endRound();
  ok(g.state === 'result', 'A 前置: 应进入 result,实际 ' + g.state);

  g.frameButtons.length = 0;
  g.render();
  const btns = bottomButtons(g);
  ok(btns.length > 0, 'A: 结算页应有可点按钮,实际 ' + btns.length);

  /* 最后一个内容按钮应该是「返回主界面」—— 它被追加在主按钮之后 */
  const last = btns[btns.length - 1];
  ok(!!last, 'A: 应有最后一个按钮');
  if (last) {
    last.cb();
    ok(g.state === 'menu', 'A: 点最后一个按钮应回到主菜单,实际 ' + g.state);
  }
  console.log('  A 结算页(常规): 最后一个是返回主界面,点击回菜单 ✓');
}

/* ---- B. 每日挑战结算页同样有 ---- */
{
  const g = boot(1334);
  g.startDaily();
  g.bank = 0;
  g.launched = 20;
  g.endRound();
  ok(g.state === 'result', 'B 前置: 应进入 result');
  g.frameButtons.length = 0;
  g.render();
  const btns = bottomButtons(g);
  const last = btns[btns.length - 1];
  ok(!!last, 'B: 每日结算页应有按钮');
  if (last) {
    last.cb();
    ok(g.state === 'menu', 'B: 每日挑战结算页应能回主菜单,实际 ' + g.state);
  }
  console.log('  B 结算页(每日挑战): 同样可以返回主界面 ✓');
}

/* ---- C. 结算页按钮不重叠 / 不越界 ---- */
for (const H of [1200, 1334, 1560]) {
  for (const daily of [false, true]) {
    const g = boot(H);
    if (daily) { g.startDaily(); g.bank = 0; g.launched = 20; }
    else { g.startGame(); g.bank = 0; g.launched = 3; }
    g.endRound();
    g.frameButtons.length = 0;
    g.render();
    const btns = bottomButtons(g).sort((a, b) => a.y - b.y);
    for (let i = 1; i < btns.length; i++) {
      const a = btns[i - 1], b = btns[i];
      const overlap = b.y < a.y + a.h - 0.5;
      ok(!overlap,
        'C: H=' + H + (daily ? ' daily' : '') + ' 按钮重叠: ' +
        JSON.stringify({ a: { y: a.y, h: a.h }, b: { y: b.y, h: b.h } }));
    }
    for (const b of btns) {
      ok(b.y >= 0 && b.y + b.h <= g.view.H + 0.5,
        'C: H=' + H + (daily ? ' daily' : '') + ' 按钮超出屏幕: y=' + b.y + ' h=' + b.h + ' H=' + g.view.H);
    }
  }
}
console.log('  C 结算页布局: 3 种屏高 × 2 种模式,按钮不重叠不越界 ✓');

/* ---- D. 暂停页有返回主界面 ---- */
{
  const g = boot(1334);
  g.startGame();
  g.state = 'pause';
  g.frameButtons.length = 0;
  g.render();
  const btns = bottomButtons(g);
  ok(btns.length >= 4, 'D: 暂停页应有 ≥4 个按钮(继续/重开/风格/返回),实际 ' + btns.length);
  const backBtn = btns[3];
  ok(!!backBtn, 'D: 暂停页应有第 4 个按钮');
  if (backBtn) {
    backBtn.cb();
    ok(g.state === 'menu', 'D: 暂停页返回按钮应回到主菜单,实际 ' + g.state);
  }
  console.log('  D 暂停页: 有返回主界面,点击回菜单 ✓');
}

/* ---- E. 暂停页按钮与音量滑条不重叠 ---- */
for (const H of [1200, 1334, 1560]) {
  const g = boot(H);
  g.startGame();
  g.state = 'pause';
  g.frameButtons.length = 0;
  g.render();
  const sliders = g.sliders || [];
  ok(sliders.length === 2, 'E: H=' + H + ' 应有 2 条滑条,实际 ' + sliders.length);
  for (const s of sliders) {
    for (const b of bottomButtons(g)) {
      /* 滑条命中区大致是 knobY ± 24 */
      const sy0 = s.knobY - 24, sy1 = s.knobY + 24;
      const overlap = b.y < sy1 && b.y + b.h > sy0;
      ok(!overlap,
        'E: H=' + H + ' 按钮(y=' + b.y + ')与滑条(' + s.key + ' knobY=' + s.knobY + ')重叠');
    }
  }
}
console.log('  E 暂停页布局: 按钮不与音量滑条重叠 ✓');

/* ---- F. 最小屏高下暂停卡片完整可见 ---- */
for (const H of [1200, 1334, 1560]) {
  const g = boot(H);
  g.startGame();
  g.state = 'pause';
  g.frameButtons.length = 0;
  g.render();
  const boxes = bottomButtons(g);
  const minY = Math.min.apply(null, boxes.map(b => b.y));
  const maxY = Math.max.apply(null, boxes.map(b => b.y + b.h));
  ok(minY >= 0, 'F: H=' + H + ' 顶部越界 minY=' + minY);
  ok(maxY <= g.view.H, 'F: H=' + H + ' 底部越界 maxY=' + maxY + ' > ' + g.view.H);
  for (const s of (g.sliders || [])) {
    ok(s.knobY + 24 <= g.view.H, 'F: H=' + H + ' 滑条 ' + s.key + ' 越界');
  }
}
console.log('  F 暂停页: 3 种屏高下内容都完整可见 ✓');

if (fails.length) {
  console.error('\n✗ 返回主界面测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('\n✓ 返回主界面测试全部通过');
