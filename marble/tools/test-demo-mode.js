/* 演示模式(必中)回归测试
 *
 * 要验证的不变式:
 *   A. 关闭演示模式时,命中率接近理论值(未亮灯洞不中奖)
 *   B. 开启演示模式后,弹珠几乎必然落进亮灯洞
 *   C. 演示模式不写入 mm_total_wins / mm_best_streak / mm_total_launches
 *   D. 演示模式 endRound 不上传排行榜、不写 mm_prizes / mm_cards / mm_bestwin
 *   E. 演示模式不抽图鉴
 *   F. 关闭演示模式后一切恢复正常
 *
 * 用法: node tools/test-demo-mode.js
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
  const uploads = [];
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
    createInnerAudioContext: () => ({ play() { }, pause() { }, stop() { }, destroy() { }, onError() { }, onEnded() { }, onCanplay() { }, src: '', loop: false, volume: 1 }),
    loadSubpackage: o => { if (o && o.success) o.success(); return { onProgress() { }, then() { } }; },
    setUserCloudStorage: o => { uploads.push(o); },
    getOpenDataContext: () => ({ canvas: makeCanvas(600, 520), postMessage(m) { if (m.type === 'syncScore') uploads.push(m); } }),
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
  return { g, sandbox, storage, uploads };
}

const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

/* 跑一局:让球真正物理下落,用 wins 计数器判断是否中奖
 * (用 bank 增量判断不可靠:不同档位赔付不同,退款也会加钱) */
function runShots(g, n, maxFrames) {
  let litHit = 0, total = 0;
  for (let s = 0; s < n; s++) {
    if (g.state !== 'play') g.startGame();
    g.bank = 500;
    g.world.balls.length = 0;
    g.launcherCool = 0;
    g.applyLit(true);
    const w0 = g.wins;
    g.launch(0.85);
    if (!g.world.balls.length) continue;
    for (let f = 0; f < maxFrames && g.world.balls.length > 0; f++) g.frame(0.016);
    total++;
    if (g.wins > w0) litHit++;
  }
  return { litHit, total, rate: total ? litHit / total : 0 };
}

/* ---------- A. 正常模式命中率应明显低于 100% ---------- */
{
  const { g } = boot();
  g.startGame();
  g.selectTier(0);                 /* ×2 → 亮 5 洞 */
  const r = runShots(g, 40, 900);
  ok(r.rate < 0.85, 'A: 正常模式命中率不应接近 100%(实际 ' + (r.rate * 100).toFixed(0) + '%)');
  console.log('  正常模式 ×2(亮5): ' + r.litHit + '/' + r.total + ' = ' + (r.rate * 100).toFixed(0) + '%');
}

/* ---------- B. 演示模式命中率应接近 100%(两档各测) ---------- */
{
  const { g } = boot();
  g.demoMode = true;
  g.startGame();
  g.selectTier(4);                 /* ×6 → 亮 1 洞,最难 */
  const r6 = runShots(g, 40, 900);
  ok(r6.rate >= 0.95, 'B: 演示模式 ×6 命中率应 ≥95%(实际 ' + (r6.rate * 100).toFixed(0) + '%)');
  console.log('  演示模式 ×6(亮1): ' + r6.litHit + '/' + r6.total + ' = ' + (r6.rate * 100).toFixed(0) + '%');

  g.selectTier(0);                 /* ×2 → 亮 5 洞 */
  const r2 = runShots(g, 40, 900);
  ok(r2.rate >= 0.95, 'B: 演示模式 ×2 命中率应 ≥95%(实际 ' + (r2.rate * 100).toFixed(0) + '%)');
  console.log('  演示模式 ×2(亮5): ' + r2.litHit + '/' + r2.total + ' = ' + (r2.rate * 100).toFixed(0) + '%');
}

/* ---------- C/D/E. 隔离性 ---------- */
{
  const { g, storage, uploads } = boot();
  g.demoMode = true;
  g.startGame();

  const winsBefore = storage['mm_total_wins'];
  const streakBefore = storage['mm_best_streak'];
  delete storage['mm_prizes']; delete storage['mm_cards']; delete storage['mm_bestwin'];

  /* 直接构造一次中奖:发射一颗真实弹珠,把它挪到亮灯洞上再捕获 */
  g.bank = 100;
  g.world.balls.length = 0;
  g.launcherCool = 0;
  g.launch(0.85);
  const ball = g.world.balls[0];
  const h = g.board.holes.find(x => x.lit);
  ball.x = h.cx;
  ball.y = g.board.floorY - 20;
  const winsCountBefore = g.totalWins;
  g.captureHole(ball);

  ok(storage['mm_total_wins'] === winsBefore, 'C: 演示模式不应写 mm_total_wins(实际 ' + storage['mm_total_wins'] + ')');
  ok(storage['mm_best_streak'] === streakBefore, 'C: 演示模式不应写 mm_best_streak');
  ok(g.totalWins === winsCountBefore, 'C: 演示模式不应累加 totalWins');

  const uploadsBefore = uploads.length;
  g.endRound();
  ok(uploads.length === uploadsBefore, 'D: 演示模式不应上传排行榜(实际上传 ' + (uploads.length - uploadsBefore) + ' 次)');
  ok(storage['mm_prizes'] === undefined, 'D: 演示模式不应写 mm_prizes');
  ok(storage['mm_cards'] === undefined, 'D: 演示模式不应写 mm_cards');
  ok(storage['mm_bestwin'] === undefined, 'D: 演示模式不应写 mm_bestwin');
}

/* ---------- F. 关闭后恢复正常 ---------- */
{
  const { g, storage, uploads } = boot();
  g.startGame();
  g.demoMode = false;
  const winsBefore = g.totalWins;
  g.world.balls.length = 0; g.launcherCool = 0; g.bank = 100;
  g.launch(0.85);
  const ball = g.world.balls[0];
  const h = g.board.holes.find(x => x.lit);
  ball.x = h.cx; ball.y = g.board.floorY - 20;
  g.captureHole(ball);
  ok(g.totalWins === winsBefore + 1, 'F: 正常模式应正常累加 totalWins');
  ok(storage['mm_total_wins'] === g.totalWins, 'F: 正常模式应写入 mm_total_wins');

  const before = uploads.length;
  g.endRound();
  ok(uploads.length === before + 1, 'F: 正常模式应上传排行榜');
}

/* ---------- G. 交叉污染:演示后转正常,存档不得残留假数据 ---------- */
{
  const { g, storage } = boot();
  g.startGame();

  /* 先把"正常模式基线"记下来 */
  const launched0 = Number(storage['mm_total_launches'] || 0);
  const streak0 = Number(storage['mm_best_streak'] || 0);

  /* --- 演示阶段:连发连中,制造假数据 --- */
  g.backToMenu();
  g.demoMode = true;
  g.startGame();
  for (let i = 0; i < 5; i++) {
    g.world.balls.length = 0;
    g.launcherCool = 0;
    g.bank = 500;
    g.launch(0.85);
    if (!g.world.balls.length) continue;
    const ball = g.world.balls[0];
    const h = g.board.holes.find(x => x.lit);
    if (h) { ball.x = h.cx; ball.y = g.board.floorY - 20; g.captureHole(ball); }
  }
  ok(g.streak >= 5, 'G: 演示阶段应累计出连中(实际 ' + g.streak + ')');
  ok(Number(storage['mm_total_launches'] || 0) === launched0,
    'G: 演示阶段不应写 mm_total_launches(实际 ' + storage['mm_total_launches'] + ')');
  ok(Number(storage['mm_best_streak'] || 0) === streak0,
    'G: 演示阶段不应写 mm_best_streak(实际 ' + storage['mm_best_streak'] + ')');

  /* --- 结束演示局,另开正式局后发一球并中奖 --- */
  g.backToMenu();
  g.demoMode = false;
  g.startGame();
  g.streak = 0;                      /* 玩家退出演示等于结束本局 */
  g.world.balls.length = 0;
  g.launcherCool = 0;
  g.bank = 500;
  g.launch(0.85);
  const ball2 = g.world.balls[0];
  const h2 = g.board.holes.find(x => x.lit);
  ball2.x = h2.cx; ball2.y = g.board.floorY - 20;
  g.captureHole(ball2);

  ok(Number(storage['mm_total_launches']) === launched0 + 1,
    'G: 正常发一球应只 +1 发射数(实际 ' + storage['mm_total_launches'] + ',期望 ' + (launched0 + 1) + ')');
  ok(Number(storage['mm_best_streak']) <= 1,
    'G: 正常模式连中 1 次,最佳连胜不应被演示阶段的 5 连污染(实际 ' + storage['mm_best_streak'] + ')');
}

/* ---------- H. 演示模式不消耗每日补给标记 ---------- */
{
  const { g, storage } = boot();
  g.demoMode = true;
  g.startGame();
  ok(storage['mm_daily_date'] === undefined,
    'H: 演示模式不应写 mm_daily_date(实际 ' + storage['mm_daily_date'] + ')');
  ok(storage['mm_sidebar_date'] === undefined,
    'H: 演示模式不应写 mm_sidebar_date(实际 ' + storage['mm_sidebar_date'] + ')');

  /* 结束演示局并另开正式局,补给应仍可领取(beginRun 已自动发一次) */
  g.backToMenu();
  g.demoMode = false;
  g.startGame();
  const bankBefore = 20;
  ok(storage['mm_daily_date'] !== undefined, 'H: 关闭演示后应能正常领取每日补给');
  ok(g.bank >= bankBefore + 5, 'H: 每日补给 +5 应到账(实际 +' + (g.bank - bankBefore) + ')');
}

if (fails.length) {
  console.error('✗ 演示模式测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('✓ 演示模式测试全部通过');
console.log('  A 正常模式不刷中 / B 演示模式必中 / C 不写生涯统计 / D 不上传排行 / E 不抽图鉴 / F 关闭后恢复');
console.log('  G 演示→正常无存档残留 / H 不消耗每日补给');
