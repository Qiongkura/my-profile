/* 演示模式表生命周期验证
 *
 * 要确认:
 *   A. toggleDemo() 开启时就建表(而不是等发球),建表耗时量级
 *   B. 换棋盘(restartRound / buildBoard)后表会失效并重建
 *   C. 切档后表会按新档位重建(lit 数变了)
 *   D. 关闭演示模式后表被清空
 *
 * 用法: node tools/test-demo-table.js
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

const { g } = boot(1334);
/* 注意:这里刻意不 startGame,保持在主菜单(round===0),
 * 才能验证"主菜单开演示不应建废表"这条路径。 */

/* A. 主菜单 toggleDemo 不该建废表;进局后由 buildBoard 预建
 *
 * 真实路径是「主菜单开关 → 开始游戏」。主菜单是 round===0 的空棋盘,
 * 在那里建表纯属浪费——startGame 会 buildBoard(1),表立刻作废还得再建。
 * 早期版本就在这里建,导致每局第一发仍要重建(实测卡 97ms)。 */
ok(g._demoTable == null, 'A: 开启前不应有表');
g.toggleDemo();
ok(g._demoTable == null, 'A: 主菜单(round=0)开启演示模式不应建表(实际建了)');
console.log('  A 主菜单开演示: 未建表 ✓(避免建废表)');

/* A2. startGame 之后表应已在转场期建好,第一发不重建 */
g.startGame();
ok(!!g._demoTable, 'A2: startGame 后应已预建表');
/* 契约变化:早期版本要求"表覆盖全部 13 洞"。实测做不到 ——
 * 三档各扫满 17×2×3 次,并集仍有棋盘只到 12 洞,缺的那个洞深扫
 * 8718 次才找到解(=11 秒),不能作为必中前提。
 * 现在每档只建 6 个洞(约 39ms),必中改由 applyLit 保证:
 * 亮灯洞只从"三档表的并集"里挑,所以覆盖率不必是 13。 */
const union = new Set();
for (const t of g._demoTables) {
  ok(!!t.table, 'A2: 每档都应有表');
  for (let i = 0; i < t.table.length; i++) if (t.table[i]) union.add(i);
}
const maxLit = 5;                       /* tiers 里最大亮灯数 */
ok(union.size >= maxLit,
  'A2: 三档并集应覆盖 >= 最大亮灯数 ' + maxLit + '(实际 ' + union.size + ')');
const reach = g._demoReachable();
ok(reach.length === union.size,
  'A2: _demoReachable 应等于三档并集(实际 ' + reach.length + ' vs ' + union.size + ')');
console.log('  A2 三档并集覆盖 ' + union.size + '/13 洞(>= 最大亮灯 5)✓');

g.bank = 500;
g.world.balls.length = 0;
g.launcherCool = 0;
g.applyLit(true);
{
  const before = g._demoTable;
  const w0 = g.wins;
  const t0 = process.hrtime.bigint();
  g.launch(0.85);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  ok(g._demoTable === before, 'A2: 开局第一发不得重建表');
  ok(ms < 20, 'A2: 开局第一发耗时应很小(实际 ' + ms.toFixed(1) + ' ms)');
  for (let f = 0; f < 900 && g.world.balls.length > 0; f++) g.update(1 / 60);
  ok(g.wins > w0, 'A2: 开局第一发应命中');
  console.log('  A2 开局第一发: ' + ms.toFixed(2) + ' ms, 表未重建, 命中 ✓');
}

/* B. restartRound 之后表应已预建,第一发不重建 */
{
  g.restartRound();
  ok(!!g._demoTable, 'B: restartRound 后应已预建表');
  g.bank = 500;
  g.world.balls.length = 0;
  g.launcherCool = 0;
  g.applyLit(true);
  const before = g._demoTable;
  const w0 = g.wins;
  const t0 = process.hrtime.bigint();
  g.launch(0.85);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  ok(g._demoTable === before, 'B: 重开一局第一发不得重建表');
  ok(ms < 20, 'B: 重开一局第一发耗时应很小(实际 ' + ms.toFixed(1) + ' ms)');
  for (let f = 0; f < 900 && g.world.balls.length > 0; f++) g.update(1 / 60);
  ok(g.wins > w0, 'B: 重开一局第一发应命中');
  console.log('  B restartRound 第一发: ' + ms.toFixed(2) + ' ms, 表未重建, 命中 ✓');
}

/* C. 换档不得重建表(性能不变式)
 *
 * 表里存的是「洞下标 → 能落进它的发射参数」,与"亮几个洞"无关,
 * 换档时物理布局没变、洞没动,表依然有效。
 *
 * 这条曾写成"切档应按新档位重建",结果导致换档后第一次发射现场重建整表,
 * 实测卡 90ms —— 正是用户反馈的"换倍率之后第一次发射会卡一下"。
 * 现在反过来锁死:换档后表对象必须还是同一个引用。 */
{
  const tableBefore = g._demoTable;

  g.selIdx = 4;
  g.bank = 500;
  g.world.balls.length = 0;
  g.launcherCool = 0;
  g.applyLit(true);
  g.launch(0.85);
  ok(g._demoTable === tableBefore, 'C: 档位 4 下发射不得重建表');
  for (let f = 0; f < 900 && g.world.balls.length > 0; f++) g.update(1 / 60);

  g.selIdx = 0;
  g.bank = 500;
  g.world.balls.length = 0;
  g.launcherCool = 0;
  g.applyLit(true);
  g.launch(0.85);
  ok(g._demoTable === tableBefore, 'C: 切到档位 0 后发射不得重建表');
  for (let f = 0; f < 900 && g.world.balls.length > 0; f++) g.update(1 / 60);

  /* 顺带确认切档后仍然必中(表复用不影响命中) */
  ok(g.wins > 0, 'C: 复用表的发球仍应命中');

  console.log('  C 换档不重建表: 表对象引用保持不变 ✓(避免发球帧卡顿)');
}

/* D. buildBoard 必须清掉旧表(覆盖 onResize 在 round 不变时重建棋盘的情况)
 *
 * onResize 会 computeView() 后 buildBoard(self.round),round 不变但几何全变。
 * 若表只按 round 判失效,这里就会留下陈旧表,演示模式会打偏。
 *
 * 注意 buildBoard 末尾在局内(round>0 且 demoMode)会立刻预建新表,
 * 所以断言的是"旧表对象必须消失"而不是"末尾无表"。 */
{
  const tableBefore = g._demoTable;
  const roundBefore = g.round;
  ok(!!tableBefore, 'D: 前置条件,此时应有表');

  /* 直接调 buildBoard 走的就是 onResize 的路径(round 不变) */
  g.buildBoard(roundBefore);
  ok(g._demoTable !== tableBefore,
    'D: buildBoard 后旧表必须作废(onResize 场景,否则表陈旧会打偏)');
  ok(!!g._demoTable, 'D: 局内 round>0 时 buildBoard 末尾应预建新表');
  console.log('  D buildBoard 作废旧表并预建新表 ✓(覆盖 onResize 场景)');
}

/* E. 返回菜单后关闭,清表 */
g.backToMenu();
g.toggleDemo();
ok(g._demoTable == null, 'E: 关闭演示模式后表应被清空');
console.log('  E 关闭演示模式: 表已清空');

if (fails.length) {
  console.error('✗ 演示模式表生命周期测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('✓ 演示模式表生命周期测试全部通过');
console.log('  A 主菜单不建废表 / A2 开局第一发不重建 / B 重开第一发不重建');
console.log('  C 换档不重建 / D buildBoard 作废旧表 / E 关闭清表');
