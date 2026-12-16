/* 每日挑战棋盘跨日唯一性:连续几天必须每天不同,同一天必须完全一致。
 *
 * 为什么单独测:棋盘种子来自 FNV-1a 散列日期字符串。
 * 相邻日期的字符串只差最后一位数字,FNV-1a 对这种情况是安全的,
 * 但如果有人换成"日期转天数再乘常数"的写法,相邻天会长得很像
 * (仅最低位不同),玩家会觉得"每天都是同一张棋盘"。
 *
 * 用法: node tools/test-daily-boards.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DIR = require('./test-target').DIR;

function makeCtx() {
  return new Proxy({}, {
    get(t, k) {
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() { } });
      if (k === 'createPattern') return () => ({});
      if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return () => { };
    },
    set() { return true; }
  });
}
function makeCanvas(w, h) {
  const c = { width: w || 2, height: h || 2, style: {} };
  c.getContext = () => makeCtx();
  c.requestAnimationFrame = () => 0;
  c.addEventListener = () => { };
  c.removeEventListener = () => { };
  c.toTempFilePathSync = () => '';
  return c;
}

function bootWithDate(dateStr) {
  const main = makeCanvas(2, 2);
  let first = true;
  const storage = {};
  const sandbox = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() } };
  const RealDate = Date;
  const fixed = new RealDate(dateStr + 'T12:00:00Z');
  sandbox.Date = function (a, b, c) {
    if (arguments.length === 0) return new RealDate(fixed.getTime());
    return new RealDate(a, b, c);
  };
  sandbox.Date.now = RealDate.now;
  sandbox.Date.prototype = RealDate.prototype;
  sandbox.wx = {
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 2, statusBarHeight: 20 }),
    getMenuButtonBoundingClientRect: () => ({ top: 48, bottom: 80, height: 32, width: 87, left: 281, right: 368 }),
    createCanvas: () => { if (first) { first = false; return main; } return makeCanvas(256, 256); },
    createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64 }),
    getStorageSync: k => (storage[k] !== undefined ? storage[k] : ''),
    setStorageSync: (k, v) => { storage[k] = v; },
    onTouchStart: () => { }, onTouchMove: () => { }, onTouchEnd: () => { }, onTouchCancel: () => { },
    onHide: () => { }, onShow: () => { },
    onAudioInterruptionBegin: () => { }, onAudioInterruptionEnd: () => { },
    onWindowResize: () => { },
    getUpdateManager: () => ({ onUpdateReady() { }, applyUpdate() { } }),
    createInnerAudioContext: () => ({ play() { }, pause() { }, stop() { }, destroy() { }, onError() { }, onEnded() { }, onCanplay() { }, src: '', loop: false, volume: 1 }),
    loadSubpackage: o => { if (o && o.success) o.success(); return { onProgress() { }, then() { } }; },
    setUserCloudStorage: () => { },
    getOpenDataContext: () => ({ canvas: makeCanvas(600, 520), postMessage() { } }),
    getLaunchOptionsSync: () => ({ scene: 1001 })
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

const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };
const sigOf = g => g.board.pegs.map(p => p.x.toFixed(2) + ',' + p.y.toFixed(2)).join('|');

const DAYS = [
  '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30',
  '2026-12-01', '2026-12-31', '2027-01-01', '2027-01-02'
];

const sigs = [];
for (const d of DAYS) {
  const g = bootWithDate(d);
  g.startDaily();
  const sig = sigOf(g);
  sigs.push(sig);
  const litSig = g.board.holes.map(h => (h.lit ? '1' : '0')).join('');
  console.log('  ' + d + '  key=' + g.dailyKey + '  钉子数=' + g.board.pegs.length
    + '  首钉=(' + g.board.pegs[0].x.toFixed(1) + ',' + g.board.pegs[0].y.toFixed(1) + ')'
    + '  亮灯=' + litSig);
  ok(g.dailyKey === d, d + ': dailyKey 应为 ' + d + ',实际 ' + g.dailyKey);
}

const uniq = new Set(sigs);
ok(uniq.size === DAYS.length,
  DAYS.length + ' 个日期应产生 ' + DAYS.length + ' 张不同棋盘,实际只有 ' + uniq.size + ' 张');

/* 同一天开两次必须完全一致(不同实例,排除"只靠内存缓存"的假一致) */
for (const d of ['2026-11-29', '2027-01-01']) {
  const a = bootWithDate(d); a.startDaily();
  const b = bootWithDate(d); b.startDaily();
  ok(sigOf(a) === sigOf(b), d + ': 同一天两个独立实例的棋盘必须一致');
}

/* 相邻日期不算"相似":用均匀度指标看两张棋盘的钉子 x 差值分布,
 * 若"隔天很像",对应钉子位置会大量接近 0。 */
{
  const a = bootWithDate('2026-11-29'); a.startDaily();
  const b = bootWithDate('2026-11-30'); b.startDaily();
  const pa = a.board.pegs, pb = b.board.pegs;
  /* 钉子数会因随机抖动撞上弹柱过滤而浮动(实测 33~35),这不影响"棋盘不同"的判断,
   * 所以只比两者共有的前缀长度,不强制数量相等。 */
  let close = 0;
  const n = Math.min(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    if (Math.abs(pa[i].x - pb[i].x) < 12 && Math.abs(pa[i].y - pb[i].y) < 12) close++;
  }
  const ratio = close / n;
  /* 钉子间距约 88px,若两棋盘无关,落在 12px 内的概率约 (24/88)^2 ≈ 7%。
   * 设 30% 作为"显著相似"阈值。 */
  ok(ratio < 0.3,
    '相邻日期棋盘过于相似(近邻钉子占比 ' + (ratio * 100).toFixed(0) + '%,阈值 30%)');
  console.log('  相邻日期近邻钉子占比 ' + (ratio * 100).toFixed(0) + '%(<30% 视为无关)'
    + '  钉子数 ' + pa.length + ' vs ' + pb.length);
}

if (fails.length) {
  console.error('\n✗ 每日棋盘测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('\n✓ 每日棋盘测试通过:' + DAYS.length + ' 个日期各不相同,同一天完全一致,相邻日不相似');
