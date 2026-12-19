/* 每日挑战跨屏幕几何 / 固定玩法步长 / 非破坏 resize 回归测试 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const DIR = require('./test-target').DIR;
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

function makeCanvas() {
  const c = { width: 2, height: 2, style: {} };
  c.getContext = () => new Proxy({}, {
    get(t, k) {
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() { } });
      if (k === 'createPattern') return () => ({});
      if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return () => { };
    }, set() { return true; }
  });
  c.requestAnimationFrame = () => 0; c.addEventListener = () => { }; c.removeEventListener = () => { };
  c.toTempFilePathSync = () => '';
  return c;
}

function boot(H, dateStr) {
  const storage = {};
  let width = 375, height = width * H / 750, resizeCb = null;
  const main = makeCanvas();
  const sb = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() } };
  const RealDate = Date, fixed = new RealDate(dateStr + 'T12:00:00Z');
  sb.Date = function (a, b, c) { return arguments.length ? new RealDate(a, b, c) : new RealDate(fixed.getTime()); };
  sb.Date.now = RealDate.now; sb.Date.prototype = RealDate.prototype;
  sb.wx = {
    getSystemInfoSync: () => ({ windowWidth: width, windowHeight: height, pixelRatio: 2, statusBarHeight: 20 }),
    getMenuButtonBoundingClientRect: () => ({ top: 48, bottom: 80, height: 32, width: 87, left: 281, right: 368 }),
    createCanvas: () => main,
    createImage: () => ({ set src(v) { }, get src() { return ''; } }),
    getStorageSync: k => storage[k] !== undefined ? storage[k] : '', setStorageSync: (k, v) => { storage[k] = v; },
    onTouchStart() { }, onTouchMove() { }, onTouchEnd() { }, onTouchCancel() { }, onHide() { }, onShow() { },
    onAudioInterruptionBegin() { }, onAudioInterruptionEnd() { }, onWindowResize: cb => { resizeCb = cb; },
    getUpdateManager: () => ({ onUpdateReady() { }, applyUpdate() { } }),
    createInnerAudioContext: () => ({ play() { }, pause() { }, stop() { }, destroy() { }, onError() { }, onEnded() { }, onCanplay() { }, src: '', loop: false, volume: 1 }),
    loadSubpackage: o => { if (o && o.success) o.success(); return { onProgress() { }, then() { } }; },
    setUserCloudStorage() { }, getOpenDataContext: () => ({ canvas: makeCanvas(), postMessage() { } }),
    getLaunchOptionsSync: () => ({ scene: 1001 })
  };
  sb.GameGlobal = sb; sb.globalThis = sb;
  const context = vm.createContext(sb), loaded = {};
  sb.require = rel => {
    const abs = path.resolve(DIR, rel); if (loaded[abs]) return; loaded[abs] = true;
    vm.runInContext(fs.readFileSync(abs, 'utf8'), context, { filename: abs });
  };
  vm.runInContext(fs.readFileSync(path.join(DIR, 'game.js'), 'utf8'), context, { filename: 'game.js' });
  return { g: sb.MG.__game, sb, resize(w, h) { width = w; height = h; if (resizeCb) resizeCb(); } };
}

function boardSig(g) { return JSON.stringify(g.board); }
function litSig(g) { return g.board.holes.map(h => h.lit ? '1' : '0').join(''); }

/* A. 同一天所有屏幕共用完整物理棋盘和首组亮灯。 */
{
  const runs = [1200, 1334, 1560].map(H => { const h = boot(H, '2026-05-06'); h.g.startDaily(); return h; });
  for (const h of runs) {
    ok(h.g.view.H === 1334, 'A: 每日逻辑高度必须固定 1334,实际=' + h.g.view.H);
    ok(boardSig(h.g) === boardSig(runs[0].g), 'A: 不同屏幕的完整棋盘必须一致');
    ok(litSig(h.g) === litSig(runs[0].g), 'A: 不同屏幕的首组亮灯必须一致');
  }
  runs[0].g.backToMenu();
  ok(runs[0].g.view.H === 1200, 'A: 回菜单后普通自适应高度应恢复');
}

function fly(H, hz) {
  const h = boot(H, '2026-05-06'), g = h.g;
  g.startDaily(); g.bank = 500; g.launch(0.85);
  let landing = -1;
  const capture = g.captureHole;
  g.captureHole = function (m) { landing = Math.floor((m.x - g.board.innerX0) / g.board.pw); return capture.call(this, m); };
  const dt = 1 / hz;
  for (let f = 0; f < Math.ceil(5 * hz) && g.world.balls.length; f++) g.update(dt);
  return { landing, launched: g.launched, lit: litSig(g) };
}

/* B. 同一日期同一输入,跨屏幕和 30/60/120Hz 落点一致。 */
{
  const results = [fly(1200, 60), fly(1334, 60), fly(1560, 60), fly(1334, 30), fly(1334, 120)];
  for (const r of results) {
    ok(r.landing === results[0].landing,
      'B: 跨屏幕/帧率落点必须一致,实际=' + results.map(x => x.landing).join(','));
    ok(r.launched === 1, 'B: 每次模拟只能消耗一发');
  }
  ok(results[0].landing >= 0, 'B: 测试球应在 5 秒内落洞,否则场景无效');
}

/* C. 每日 resize 只改显示,不销毁在飞弹珠。 */
{
  const h = boot(1334, '2026-05-06'), g = h.g;
  g.startDaily(); g.launch(0.85);
  const world = g.world, board = g.board, ball = g.world.balls[0];
  const bank = g.bank, launched = g.launched, order = g.litOrder.slice();
  h.resize(402, 874);
  ok(g.world === world && g.board === board, 'C: resize 不能重建每日 world/board');
  ok(g.world.balls[0] === ball, 'C: resize 必须保留同一颗在飞弹珠');
  ok(g.bank === bank && g.launched === launched, 'C: resize 不能退款或消耗发数');
  ok(g.litOrder.join(',') === order.join(','), 'C: resize 不能重排亮灯');
  ok(g.view.H === 1334, 'C: resize 后每日逻辑高度仍固定');
}

/* D. 普通模式仍使用原 variable dt。 */
{
  const h = boot(1334, '2026-05-06'), g = h.g;
  g.startGame();
  let seen = 0;
  const step = g.world.step;
  g.world.step = function (dt, sub) { seen = dt; return step.call(this, dt, sub); };
  g.update(0.027);
  ok(Math.abs(seen - 0.027) < 1e-9, 'D: 普通模式 world.step 应收到原 dt=0.027,实际=' + seen);
}

/* E. 每日玩法 RNG 与棋盘 RNG 独立:重建棋盘消耗随机数不改变后续玩法随机序列。 */
{
  const a = boot(1334, '2026-05-06'), b = boot(1334, '2026-05-06');
  a.g.startDaily(); b.g.startDaily();
  a.g.buildBoard(a.g.round);            /* 只重新消费棋盘 RNG */
  const seqA = [], seqB = [];
  for (let i = 0; i < 8; i++) { seqA.push(a.g.playRandom()); seqB.push(b.g.playRandom()); }
  ok(seqA.join(',') === seqB.join(','),
    'E: 棋盘 RNG 消费不能改变玩法随机流,实际=' + seqA.map(x => x.toFixed(3)).join('/') + ' vs ' + seqB.map(x => x.toFixed(3)).join('/'));
}

/* F. 蓄力/松手输入路径同样按固定步长折叠,30/60/120Hz 得到同一初速。 */
{
  function charged(hz, seconds) {
    const h = boot(1334, '2026-05-06'), g = h.g;
    g.startDaily(); g.bank = 500;
    g.handleKey({ action: 'charge', down: true });
    const frames = Math.round(seconds * hz);
    for (let i = 0; i < frames; i++) g.update(1 / hz);
    g.handleKey({ action: 'charge', down: false });
    /* 松手到触珠前球由托珠口支撑。比较的是撞击后的真实初速。 */
    const framesToImpact = Math.round(hz * h.sb.MG.config.launcher.returnTime);
    for (let i = 0; i < framesToImpact; i++) g.update(1 / hz);
    const ball = g.world.balls[0];
    ok(ball && ball.vy < 0, 'F: 杆头回位后球应获得向上的初速');
    return ball ? { x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy, launched: g.launched } : null;
  }
  for (const seconds of [0.1, 0.3]) {
    const results = [30, 60, 120].map(hz => charged(hz, seconds));
    ok(results.every(Boolean), 'F: 每档帧率都应完成发射(hold=' + seconds + 's)');
    if (results.every(Boolean)) {
      const base = results[0];
      ok(results.every(r => Math.abs(r.vx - base.vx) < 1e-6 && Math.abs(r.vy - base.vy) < 1e-6
        && Math.abs(r.x - base.x) < 1e-6 && Math.abs(r.y - base.y) < 1e-6),
        'F: 同一按住 ' + seconds + 's 跨 30/60/120Hz 初速/位置应一致,实际=vx '
        + results.map(r => r.vx.toFixed(4)).join('/') + ' vy ' + results.map(r => r.vy.toFixed(4)).join('/'));
      ok(results.every(r => r.launched === 1), 'F: 每次只应消耗一发(hold=' + seconds + 's)');
    }
  }
}

/* G. 演示开关开着点每日挑战时,选洞也要走日期随机流,不能退回 Math.random。 */
{
  function pickDemo() {
    const h = boot(1334, '2026-05-06');
    h.g.demoMode = true; h.g.startDaily();
    const shot = h.g._demoShot(0.85);
    return shot ? shot.idx : -1;
  }
  ok(pickDemo() === pickDemo(), 'G: 演示+每日组合也不能依赖无种子随机');
}

if (fails.length) {
  console.error('\n✗ 每日确定性测试失败 ' + fails.length + ' 项:');
  fails.forEach(f => console.error('  - ' + f));
  process.exit(1);
}
console.log('✓ 每日挑战跨屏幕棋盘 / 固定玩法步长 / 非破坏 resize / 普通模式兼容全部通过');
