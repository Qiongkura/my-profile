/* 演示模式帧率无关性测试(针对审查意见②:高刷设备倍速)
 *
 * 不变式:
 *   A. 同一球在 60Hz / 120Hz / 30Hz 下喂同样的真实时间,
 *      物理推进的步数必须基本相同(= 流速一致,不会在 120Hz 上放成 2 倍速)。
 *   B. 三种刷新率下,落点必须完全相同(证明累加器不破坏确定性)。
 *   C. 单帧积压有上限:喂一个巨大的 dt 不能把物理一次推进一大段。
 *
 * 用法: node tools/test-demo-framerate.js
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
function boot(H) {
  const mainCanvas = makeCanvas(2, 2);
  let first = true;
  const storage = {};
  const sandbox = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() } };
  sandbox.wx = {
    getSystemInfoSync: () => { const cssW = 375, cssH = cssW * H / 750; return { windowWidth: cssW, windowHeight: cssH, pixelRatio: 2, statusBarHeight: 20 }; },
    getMenuButtonBoundingClientRect: () => ({ top: 48, bottom: 80, height: 32, width: 87, left: 281, right: 368 }),
    createCanvas: () => { if (first) { first = false; return mainCanvas; } return makeCanvas(256, 256); },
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
  sandbox.require = rel => { const abs = path.resolve(DIR, rel); if (loaded[abs]) return; loaded[abs] = true; vm.runInContext(fs.readFileSync(abs, 'utf8'), ctx, { filename: abs }); };
  vm.runInContext(fs.readFileSync(path.join(DIR, 'game.js'), 'utf8'), ctx, { filename: 'game.js' });
  const g = sandbox.MG.__game;
  if (!g) throw new Error('游戏未启动');
  return { g, sandbox };
}

const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

/* 以指定帧率跑同一个球,返回 { frames, steps, landingIdx }
 *
 * 关键:_demoShot() 每发都随机挑一个亮灯洞,导致三次运行的发射参数不同,
 * 那不是"同一球"。这里直接复用一组固定参数注入弹珠,只让帧率变化,
 * 才是对"帧率无关性"的正确测试。 */
function runAt(hz, realSeconds) {
  const { g, sandbox } = boot(1334);
  g.demoMode = true;
  g.startGame();
  g._buildDemoTable();
  g.bank = 500;
  g.world.balls.length = 0;
  g.launcherCool = 0;
  g.applyLit(true);

  /* 统计物理步数 */
  let steps = 0;
  const origStep = g.world.step;
  g.world.step = function (dt, sub) { steps++; return origStep.call(this, dt, sub); };

  let landing = -1;
  const oc = g.captureHole;
  g.captureHole = function (m) {
    landing = Math.floor((m.x - g.board.innerX0) / g.board.pw);
    return oc.call(this, m);
  };

  /* 固定参数:直接构造弹珠,绕过 launch 的随机挑选。
   * 参数取表里任一可用解,保证这一球会进洞。 */
  const b = g.board;
  let params = null;
  for (let i = 0; i < g._demoTable.length && !params; i++) {
    if (g._demoTable[i]) params = g._demoTable[i];
  }
  if (!params) return null;

  const Marble = sandbox.MG.entities.Marble;
  const m = new Marble(params.x, b.lane.spawn.y, params.vx, params.vy, 0);
  m.bet = 1;
  m.mult = 2;
  g.world.addBall(m);
  g._fixedAcc = 0;

  const dt = 1 / hz;
  const maxFrames = Math.ceil(realSeconds * hz);
  let frames = 0;
  for (; frames < maxFrames && g.world.balls.length > 0; frames++) {
    g.update(dt);
  }
  g.world.step = origStep;
  g.captureHole = oc;
  return { frames, steps, landing };
}

const REAL = 4.0;   /* 4 秒真实时间,足够球落洞 */

const r60 = runAt(60, REAL);
const r120 = runAt(120, REAL);
const r30 = runAt(30, REAL);

console.log('  60Hz : frames=' + r60.frames + '  物理步数=' + r60.steps + '  落点=' + r60.landing);
console.log('  120Hz: frames=' + r120.frames + '  物理步数=' + r120.steps + '  落点=' + r120.landing);
console.log('  30Hz : frames=' + r30.frames + '  物理步数=' + r30.steps + '  落点=' + r30.landing);

/* A. 流速一致:物理步数应接近(容许 1 帧的调度误差) */
ok(Math.abs(r120.steps - r60.steps) <= 2,
  'A: 120Hz 与 60Hz 的物理步数应接近(60Hz=' + r60.steps + ', 120Hz=' + r120.steps + ')'
  + ' —— 若 120Hz 约为两倍则说明存在倍速');
ok(Math.abs(r30.steps - r60.steps) <= 2,
  'A: 30Hz 与 60Hz 的物理步数应接近(60Hz=' + r60.steps + ', 30Hz=' + r30.steps + ')');

/* A2. 120Hz 的帧数应约为 60Hz 的两倍(证明测试确实按不同帧率在跑) */
ok(r120.frames > r60.frames * 1.5,
  'A2: 120Hz 应产生约两倍于 60Hz 的帧数(60Hz=' + r60.frames + ', 120Hz=' + r120.frames + ')');

/* B. 落点完全一致 */
ok(r60.landing === r120.landing && r60.landing === r30.landing,
  'B: 三种刷新率落点必须相同(60Hz=' + r60.landing + ', 120Hz=' + r120.landing
  + ', 30Hz=' + r30.landing + ')');
ok(r60.landing >= 0, 'B: 这一球应该落进某个洞(实际 ' + r60.landing + ')');

/* C. 卡顿兜底:喂一个 1 秒的巨大 dt,单帧最多推进 3 步 */
{
  const { g } = boot(1334);
  g.demoMode = true;
  g.startGame();
  g._buildDemoTable();
  g.bank = 500;
  g.world.balls.length = 0;
  g.launcherCool = 0;
  g.applyLit(true);
  g.launch(0.85);

  let steps = 0;
  const origStep = g.world.step;
  g.world.step = function (dt, sub) { steps++; return origStep.call(this, dt, sub); };

  g.update(1.0);          /* 模拟切后台回来 */
  ok(steps <= 3, 'C: 单帧物理步数应有上限 3(实际 ' + steps + ')');
  console.log('  C 卡顿兜底: dt=1.0s 时单帧推进 ' + steps + ' 步 (上限 3)');

  g.world.step = origStep;
}

if (fails.length) {
  console.error('✗ 帧率无关性测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('✓ 帧率无关性测试全部通过');
console.log('  A 流速与刷新率无关 / B 落点与刷新率无关 / C 卡顿有上限');
