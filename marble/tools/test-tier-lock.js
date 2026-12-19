/* 倍率漏洞回归测试
 *
 * 历史漏洞:球飞行途中切换倍率,可以用高档位的赔付(n.mult)配低档位的中奖率
 * (亮灯数更多),每发稳赚。根因有两处:
 *   1) selectTier() 不检查场上是否有球在飞
 *   2) selectTier() 每次都调 applyLit() 重新随机亮灯,等于零成本无限刷新
 *
 * 本测试验证以下行为:
 *   A. 有球在飞时 selectTier() 不改变档位
 *   B. 反复切档不改变亮灯"位置"(只能改亮几个)
 *   C. 切档后亮灯数量等于当前档位的 lit
 *   D. 同一发内亮灯顺序固定
 *   E. 两排倍率键的触摸区和右侧长拉杆互不干扰
 *
 * 用法: node tools/test-tier-lock.js [dist目录]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DIR = require('./test-target').resolveDir(process.argv[2]);

/* ---- 最小小游戏环境 ---- */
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
  const c = { width: w || 750, height: h || 1334, style: {} };
  c.getContext = () => makeCtx();
  c.requestAnimationFrame = () => 0;
  c.addEventListener = () => { };
  c.removeEventListener = () => { };
  c.toTempFilePathSync = () => '';
  return c;
}

function boot() {
  const mainCanvas = makeCanvas(750, 1334);
  let first = true;
  const storage = {};
  const sandbox = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() } };
  sandbox.wx = {
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 2, statusBarHeight: 20 }),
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
    createInnerAudioContext: () => ({
      play() { }, pause() { }, stop() { }, destroy() { },
      onError() { }, onEnded() { }, onCanplay() { },
      src: '', loop: false, volume: 1
    }),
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
const litSet = g => g.board.holes.map((h, i) => (h.lit ? i : -1)).filter(i => i >= 0);
const litCount = g => g.board.holes.filter(h => h.lit).length;

const { g } = boot();
g.startGame();
g.bank = 1000;

/* ---- A. 飞行中禁止切档 ---- */
g.selectTier(0);                 /* ×2 */
const idxBefore = g.selIdx;
g.launch(0.8);
ok(g.world.balls.length === 1, '发射后应有一颗球在飞(实际 ' + g.world.balls.length + ')');
g.selectTier(4);                 /* 球在飞,切 ×6 */
ok(g.selIdx === idxBefore, 'A: 飞行中切档应被拦截(档位变了 ' + idxBefore + ' → ' + g.selIdx + ')');
ok(g.tier().mult === 2, 'A: 赔付倍率不应被飞行中切档改变');

/* ---- B. 反复切档不重排亮灯顺序 ----
 * 亮灯数量随档位变(×2 亮 5 个、×6 亮 1 个)是正确行为,
 * 要验证的是重排:所有档位的亮灯都应取自同一个固定顺序的前缀。
 * 以最低档(亮灯最多)的前缀顺序为基准,检查其他档位是它的前缀。 */
g.world.balls.length = 0;
g.selectTier(4);                       /* 先切到别的档,确保下面的 selectTier(0) 会生效 */
g.selectTier(0);                       /* ×2 = 亮 5,最多 */
const litOrderRef = g.litOrder.slice();
const fullSet = litSet(g);
let orderBroken = 0;
for (let i = 0; i < 30; i++) {
  g.world.balls.length = 0;
  g.selectTier(4);                     /* 切走 */
  g.selectTier(0);                     /* 切回,若实现会重排这里就会变 */
  const cur = litSet(g);
  const expect = fullSet.slice(0, g.tier().lit);
  if (cur.join(',') !== expect.join(',')) orderBroken++;
  if (g.litOrder.join(',') !== litOrderRef.join(',')) orderBroken++;
}
ok(orderBroken === 0, 'B: 切档不应重排亮灯顺序(不符 ' + orderBroken + ' 次)');

/* ---- C. 切档后亮灯数匹配当前档位 ---- */
let countMismatch = 0;
for (let t = 0; t < 5; t++) {
  g.world.balls.length = 0;
  g.selectTier(t);
  const expect = g.tier().lit;
  const actual = litCount(g);
  if (actual !== expect) countMismatch++;
}
ok(countMismatch === 0, 'C: 切档后亮灯数应等于档位 lit(不符 ' + countMismatch + ' 次)');

/* ---- D. 同一发内亮灯顺序固定(切档只裁剪,不打乱) ---- */
g.world.balls.length = 0;
g.selectTier(0);                 /* ×2 亮 5 */
const set5 = litSet(g);
g.selectTier(4);                 /* ×6 亮 1 */
const set1 = litSet(g);
ok(set1.length === 1 && set5.indexOf(set1[0]) >= 0,
  'D: ×6 的亮灯应是 ×2 亮灯集合的子集(5=' + set5.join(',') + ' 1=' + set1.join(',') + ')');

/* ---- E. 从渲染器实际注册的按钮测试两行排布、换档和下拉 ---- */
{
  const { g: game } = boot();
  const point = (x, y) => ({
    x: game.view.offX + x * game.view.scale, y: game.view.offY + y * game.view.scale
  });
  function tap(btn) {
    const p = point(btn.x + btn.w / 2, btn.y + btn.h / 2);
    game.handleDown(p);
    game.handleUp(p);
  }
  for (const daily of [false, true]) {
    if (daily) game.startDaily(); else game.startGame();
    game.render();
    const lane = game.board.lane, r = lane.plunger;
    const buttons = game._tierCbs.map(cb => game.frameButtons.find(b => b.cb === cb));
    ok(buttons.length === 5 && buttons.every(Boolean), 'E: 应显示五个倍率键');
    if (!buttons.every(Boolean)) continue;
    const [a, b, c, d, e] = buttons;
    ok(a.y === b.y && b.y === c.y && d.y === e.y && a.y + a.h <= d.y, 'E: 应为上三下二');
    ok(a.x + a.w <= b.x && b.x + b.w <= c.x && d.x + d.w <= e.x, 'E: 换档热区不能重叠');
    ok(buttons.every(btn => btn.x > game._bar.x + game._bar.w && btn.x + btn.w <= lane.cx - 48),
      'E: 倍率键不得挤入力度条或拉杆触摸区');
    for (const i of [1, 2, 3, 4, 0]) {
      tap(buttons[i]);
      ok(game.selIdx === i && !game.launched && !game.charging, 'E: 点击第 ' + (i + 1) + ' 档应只换档');
    }
    tap({ x: a.x, y: a.y + a.h, w: e.x + e.w - a.x, h: d.y - a.y - a.h });
    tap({ x: a.x + a.w, y: a.y, w: b.x - a.x - a.w, h: a.h });
    ok(game.selIdx === 0 && !game.launched && !game.charging, 'E: 行列缝隙不能误发或切档');
    game.bank = 1;
    game.render();
    tap(e);
    ok(game.selIdx === 0 && !game.launched, 'E: 点击灰色倍率键不应触发发射');
    game.bank = 10;
    game.render();
    game.handleDown(point(lane.cx, r.gripY));
    game.handleMove(point(e.x + e.w / 2, e.y + e.h / 2));
    game.handleUp(point(lane.cx, r.gripY + r.stroke + 1));
    ok(game.selIdx === 0 && game.launched === 1 && game.bank === 9, 'E: 下拉途中经过倍率键不应切档');
    ok(game.plungerOffset() === r.stroke, 'E: 握把应能到达满行程');
  }
}

if (fails.length) {
  console.error('✗ 倍率漏洞测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('✓ 倍率漏洞回归测试全部通过');
console.log('  A 飞行中禁止切档 / B 切档不改亮灯位置 / C 亮灯数匹配档位 / D 亮灯顺序固定 / E 双排倍率键与拉杆');
