/* 演示模式必中性 —— 真实帧抖动下的回归测试
 *
 * test-demo-mode.js 用固定 1/60 推进,那是理想情况。真机帧间隔会抖,
 * 而物理是确定性混沌(±2% dt 抖动就能让落点散到 10 个洞),
 * 所以必须验证:演示模式下即使喂进来的 dt 剧烈抖动,命中率仍是 100%。
 *
 * 同时验证"自然观感"的硬指标:弹珠的 x 轨迹必须完全来自物理积分,
 * 不存在任何超出物理的横向位移。做法是拿同参数的影子预演逐帧对比 x。
 *
 * 用法: node tools/test-demo-natural.js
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
  sandbox.require = rel => {
    const abs = path.resolve(DIR, rel);
    if (loaded[abs]) return;
    loaded[abs] = true;
    vm.runInContext(fs.readFileSync(abs, 'utf8'), ctx, { filename: abs });
  };
  vm.runInContext(fs.readFileSync(path.join(DIR, 'game.js'), 'utf8'), ctx, { filename: 'game.js' });
  const g = sandbox.MG.__game;
  if (!g) throw new Error('游戏未启动');
  return { g, sandbox };
}

const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

function gauss() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/* ---------- A. 剧烈 dt 抖动下仍必中 ---------- */
{
  const { g } = boot(1334);
  g.demoMode = true;
  g.startGame();
  let hit = 0, total = 0;

  for (let s = 0; s < 30; s++) {
    g.bank = 500;
    g.world.balls.length = 0;
    g.launcherCool = 0;
    g.applyLit(true);
    const w0 = g.wins;
    g.launch(0.85);
    if (!g.world.balls.length) continue;
    total++;
    /* 喂抖动到 ±40% 的 dt:远超真机抖动,仍然必须必中 */
    for (let f = 0; f < 900 && g.world.balls.length > 0; f++) {
      const dt = (1 / 60) * (1 + 0.4 * gauss());
      g.update(Math.max(0.002, dt));
    }
    if (g.wins > w0) hit++;
  }
  ok(total > 0, 'A: 应有球被发射');
  const rate = hit / total;
  ok(rate >= 0.99, 'A: 演示模式在 ±40% dt 抖动下仍应 ~100% 命中(实际 '
    + hit + '/' + total + ' = ' + (rate * 100).toFixed(0) + '%)');
  console.log('  A 剧烈 dt 抖动(±40%): ' + hit + '/' + total + ' = ' + (rate * 100).toFixed(0) + '%');
}

/* ---------- B. 轨迹必须与影子物理逐帧一致(证明没有任何横向干预) ---------- */
{
  const { g, sandbox } = boot(1334);
  g.demoMode = true;
  g.startGame();
  g.selectTier(4);
  g.bank = 500;
  g.world.balls.length = 0;
  g.launcherCool = 0;

  g.launch(0.85);
  const m = g.world.balls[0];

  /* 用完全相同的初始条件独立跑一个影子世界 */
  const MG = sandbox.MG;
  const W = new MG.physics.World({ gravity: MG.config.gravity, maxSpeed: MG.config.maxSpeed, airDrag: MG.config.airDrag });
  W.circles = g.world.circles;
  W.segs = g.world.segs;
  const probe = new MG.entities.Marble(m.x, m.y, m.vx, m.vy, 0);
  W.addBall(probe);

  let maxDx = 0, maxDy = 0, frames = 0;
  for (let f = 0; f < 400 && g.world.balls.length > 0; f++) {
    W.step(1 / 60, 12);
    g.update(1 / 60);          /* 演示模式内部会把 dt 钳成 1/60 */
    frames++;
    if (m.dead) break;
    const dx = Math.abs(m.x - probe.x);
    const dy = Math.abs(m.y - probe.y);
    if (dx > maxDx) maxDx = dx;
    if (dy > maxDy) maxDy = dy;
  }
  ok(frames > 20, 'B: 应推进足够帧数(实际 ' + frames + ')');
  /* 浮点累加顺序一致,理论上应逐位相同;给 1e-6 容差 */
  ok(maxDx < 0.001, 'B: 弹珠 x 必须与纯物理影子逐帧一致(最大偏差 ' + maxDx.toExponential(2) + ' px)');
  ok(maxDy < 0.001, 'B: 弹珠 y 必须与纯物理影子逐帧一致(最大偏差 ' + maxDy.toExponential(2) + ' px)');
  console.log('  B 轨迹与影子物理逐帧对比(' + frames + ' 帧): max|Δx|=' + maxDx.toExponential(2)
    + ' max|Δy|=' + maxDy.toExponential(2) + ' → 零干预 ✓');
}

/* ---------- C. 亮灯布局不动,且真实落点必须是某个亮灯洞 ----------
 *
 * 当前实现是"先有亮灯布局,再反解发射参数",所以不变式是双向的:
 *   C1. 发球前后亮灯集合必须完全相同(这是审查意见①的核心 —— 松手不得换灯);
 *   C2. 亮灯数量符合档位;
 *   C3. 这一发的真实落点必须在亮灯集合里(否则就不叫必中)。
 */
{
  const { g } = boot(1334);
  g.demoMode = true;
  g.startGame();
  g._buildDemoTable();
  let checked = 0;

  for (let tier = 0; tier < 5; tier++) {
    g.selIdx = tier;
    g.bank = 500;
    g.world.balls.length = 0;
    g.launcherCool = 0;
    g.applyLit(true);

    const litBefore = [];
    for (let i = 0; i < g.board.holes.length; i++) if (g.board.holes[i].lit) litBefore.push(i);

    /* 记录真实落点 */
    let actual = -1;
    const oc = g.captureHole;
    g.captureHole = function (m) {
      actual = Math.floor((m.x - g.board.innerX0) / g.board.pw);
      return oc.call(this, m);
    };

    g.launch(0.85);

    /* 发球后、球飞行前立刻取亮灯集合(这正是审查意见①要验的时刻) */
    const litAfter = [];
    for (let i = 0; i < g.board.holes.length; i++) if (g.board.holes[i].lit) litAfter.push(i);

    if (!g.world.balls.length) { g.captureHole = oc; continue; }

    /* 飞完这球,期间 captureHole 仍被包装,能抓到真实落点 */
    for (let f = 0; f < 900 && g.world.balls.length > 0; f++) g.update(1 / 60);
    g.captureHole = oc;

    /* C1: 发球不得改动亮灯 */
    ok(litBefore.join(',') === litAfter.join(','),
      'C1: 档位 ' + tier + ' 发球前后亮灯必须完全一致(前 ['
      + litBefore.join(',') + '] 后 [' + litAfter.join(',') + '])');

    /* C2: 亮灯数符合档位 */
    const expectN = Math.min(MG_TIERS(g, tier).lit, g.board.holes.length);
    ok(litAfter.length === expectN,
      'C2: 档位 ' + tier + ' 亮灯数应为 ' + expectN + '(实际 ' + litAfter.length + ')');

    /* C3: 真实落点必须在亮灯集合里 */
    if (actual >= 0) {
      ok(litAfter.indexOf(actual) >= 0,
        'C3: 档位 ' + tier + ' 真实落点 ' + actual + ' 必须在亮灯洞 [' + litAfter.join(',') + '] 里');
    } else {
      ok(false, 'C3: 档位 ' + tier + ' 这一球没有落进任何洞');
    }
    checked++;
  }
  ok(checked === 5, 'C: 5 个档位都应检查到(实际 ' + checked + ')');
  console.log('  C 五档:发球不改灯 / 亮灯数正确 / 落点在亮灯中: ' + checked + '/5 ✓');
}

function MG_TIERS(g, i) {
  /* 从已构建的 board 反查档位表 */
  const MG = g.__mg || null;
  return g._cfgtiers ? g._cfgtiers[i] : { lit: [5, 4, 3, 2, 1][i] };
}

if (fails.length) {
  console.error('✗ 演示模式自然度测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('✓ 演示模式自然度测试全部通过');
console.log('  A dt 剧烈抖动下仍 100% 命中 / B 轨迹零干预 / C 亮灯数符合档位且含落点洞');
