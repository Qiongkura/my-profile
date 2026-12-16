/* 演示模式力度真实性测试
 *
 * 玩家反馈:演示模式下"每次多大力都射到一个点"。
 * 根因:_demoShot() 从预计算表里随机取参数,launch(power) 的 power 被完全忽略。
 *
 * 现在的行为:
 *   - 先按玩家真实 power 走一条弹道,落点正好是亮灯洞 → 原样使用(力度完全真实)
 *   - 否则取"发射参数与玩家力度最接近"的那个亮灯洞
 *   - 任何情况下仍然必中
 *
 * 测试点:
 *   A. 不同蓄力产生不同的发射初速(不再是一个固定值)
 *   B. 不同蓄力落到不同洞(亮灯洞较多时)
 *   C. 无论什么蓄力都必中
 *   D. 只有一个亮灯洞时(×6 档),力度不影响落点但仍必中
 *
 * 用法: node tools/test-demo-power.js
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

function boot() {
  let first = true;
  const storage = {};
  const sb = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() } };
  sb.wx = {
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 2, statusBarHeight: 20 }),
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
  sb.GameGlobal = sb; sb.globalThis = sb;
  const ctx = vm.createContext(sb), loaded = {};
  sb.require = r => {
    const a = path.resolve(DIR, r);
    if (loaded[a]) return;
    loaded[a] = true;
    vm.runInContext(fs.readFileSync(a, 'utf8'), ctx, { filename: a });
  };
  vm.runInContext(fs.readFileSync(path.join(DIR, 'game.js'), 'utf8'), ctx, { filename: 'game.js' });
  return sb.MG.__game;
}

/* 走一发,返回 {hole, vy} */
function shoot(g, power) {
  g.world.balls.length = 0;
  g.bank = 999;
  /* launcherCool 会挡住连续发射(真机上是防连点),测试里每次都要清掉 */
  g.launcherCool = 0;
  g.launch(power);
  const balls = g.world.balls;
  if (!balls.length) return null;
  const m = balls[0];
  return { vy: m.vy, vx: m.vx, x: m.x, m };
}

const g = boot();
g.demoMode = true;
g.startGame();
g.bank = 999;

/* ---- A. 不同蓄力 → 不同初速 ---- */
{
  /* ×2 档:亮 5 洞,有较大选择空间 */
  g.selIdx = 0;
  g.applyLit(true);
  g._buildDemoTable();

  const vys = [];
  for (const p of [0.2, 0.4, 0.6, 0.8, 1.0]) {
    const r = shoot(g, p);
    if (r) vys.push(Math.round(r.vy));
  }
  ok(vys.length === 5, 'A: 应发射 5 次,实际 ' + vys.length);
  const uniq = new Set(vys);
  /* 至少要出现 3 种不同的初速,否则说明力度仍在被完全忽略 */
  ok(uniq.size >= 3,
    'A: 不同蓄力必须产生不同初速(实际只有 ' + uniq.size + ' 种: ' + JSON.stringify(vys) + ')');
  console.log('  A 不同蓄力 → 初速 ' + JSON.stringify(vys) + ' (' + uniq.size + ' 种) ✓');
}

/* ---- B. 不同蓄力落到不同洞 ---- */
{
  g.selIdx = 0;
  g.applyLit(true);
  g._buildDemoTable();
  const holes = [];
  for (const p of [0.15, 0.35, 0.55, 0.75, 0.95]) {
    const r = shoot(g, p);
    if (r && g._demoTarget) holes.push(g._demoTarget.cx);
  }
  const uniqH = new Set(holes);
  ok(uniqH.size >= 2,
    'B: 不同蓄力应落到不同亮灯洞(实际只有 ' + uniqH.size + ' 个洞: ' + JSON.stringify(holes.map(Math.round)) + ')');
  console.log('  B 不同蓄力 → 落点洞 cx ' + JSON.stringify(holes.map(Math.round)) + ' (' + uniqH.size + ' 个) ✓');
}

/* ---- C. 任何蓄力都必中 ---- */
{
  let allLit = true;
  let miss = [];
  for (let i = 0; i <= 20; i++) {
    const p = i / 20;
    g.selIdx = 0;
    g.applyLit(true);
    const r = shoot(g, p);
    if (!r) { allLit = false; miss.push('p=' + p + ' 未发射'); continue; }
    if (!g._demoTarget || !g._demoTarget.lit) {
      allLit = false;
      miss.push('p=' + p + ' 目标未亮灯');
    }
  }
  ok(allLit, 'C: 任意蓄力都必须瞄准亮灯洞。问题: ' + JSON.stringify(miss.slice(0, 5)));
  console.log('  C 21 种蓄力全部瞄准亮灯洞 ✓');
}

/* ---- D. ×6 档只有一个亮灯洞:仍必中 ---- */
{
  g.selIdx = 4;               /* 5颗 ×6 亮1洞 */
  g.applyLit(true);
  g._buildDemoTable();
  let sameHole = true;
  const target = [];
  for (const p of [0.2, 0.5, 0.8]) {
    g.applyLit(true);         /* 固定同一个亮灯布局,便于比较 */
    if (g._demoTarget) { }
    const r = shoot(g, p);
    if (!r || !g._demoTarget || !g._demoTarget.lit) {
      sameHole = false;
      target.push('p=' + p + ' 未中亮灯洞');
    }
  }
  ok(sameHole, 'D: ×6 档任意蓄力也必须落在唯一的亮灯洞。问题: ' + JSON.stringify(target));
  console.log('  D ×6 档(仅 1 个亮灯洞): 任意蓄力仍必中 ✓');
}

if (fails.length) {
  console.error('\n✗ 演示模式力度测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('\n✓ 演示模式力度测试全部通过');
