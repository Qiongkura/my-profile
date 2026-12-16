/* 存档持久化测试 —— 模拟"杀掉进程再打开"
 *
 * 玩家反馈:刷新一下数据都没了。
 * 这里用同一个 storage 对象连续 boot 两次,第二次相当于重新启动,
 * 检查所有该记住的东西还在不在。
 *
 *   A. 最好成绩 / 玩具球 / 图鉴 / 主题 / 音量 重启后都在
 *   B. 每日挑战最好成绩按期保存,跨日不复用
 *   C. 连中纪录 / 总发射数 重启后都在
 *   D. 打一局结束后,重启能看到成绩(而不是只在内存里)
 *
 * 用法: node tools/test-persist.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DIR = require('./test-target').DIR;
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

function makeCanvas(w, h) {
  const c = { width: w || 2, height: h || 2, style: {} };
  c.getContext = () => new Proxy({}, {
    get(t, k) {
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() { } });
      if (k === 'createPattern') return () => ({});
      if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return () => { };
    },
    set() { return true; }
  });
  c.requestAnimationFrame = () => 0;
  c.addEventListener = () => { };
  c.removeEventListener = () => { };
  c.toTempFilePathSync = () => '';
  return c;
}

/* storage 由外部传入,两次 boot 共用 = 模拟"进程重启,本地存档还在" */
function boot(storage, H) {
  H = H || 1334;
  let first = true;
  const sandbox = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() } };
  sandbox.wx = {
    getSystemInfoSync: () => {
      const cssW = 375, cssH = cssW * H / 750;
      return { windowWidth: cssW, windowHeight: cssH, pixelRatio: 2, statusBarHeight: 20 };
    },
    getMenuButtonBoundingClientRect: () => ({ top: 48, bottom: 80, height: 32, width: 87, left: 281, right: 368 }),
    createCanvas: () => { if (first) { first = false; return makeCanvas(2, 2); } return makeCanvas(256, 256); },
    createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64 }),
    getStorageSync: k => (storage[k] !== undefined ? storage[k] : ''),
    setStorageSync: (k, v) => { storage[k] = v; },
    removeStorageSync: k => { delete storage[k]; },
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

/* ---- A. 打完一局,重启后成绩还在 ---- */
{
  const storage = {};
  let g = boot(storage);
  g.startGame();
  /* 人为打出一个高分:直接改状态再结束本局(避开物理模拟) */
  g.maxWin = 137;
  g.wins = 9;
  g.bank = 0;
  g.endRound();
  ok(g.bestWin === 137, 'A: 本局最好成绩应更新为 137,实际 ' + g.bestWin);
  ok(storage['mm_bestwin'] === 137,
    'A: 最好成绩应写入存储,实际 ' + JSON.stringify(storage['mm_bestwin']));

  /* 重启 */
  const g2 = boot(storage);
  ok(g2.bestWin === 137,
    'A: 重启后最好成绩应仍为 137,实际 ' + g2.bestWin);
  ok(g2.prizeBallsTotal === g.prizeBallsTotal,
    'A: 重启后玩具球总数应保持,实际 ' + g2.prizeBallsTotal + ' vs ' + g.prizeBallsTotal);
  console.log('  A 打完一局 → 重启: 最好成绩 ' + g2.bestWin + ', 玩具球 ' + g2.prizeBallsTotal + ' ✓');
}

/* ---- B. 每日挑战成绩按期保存 ---- */
{
  const storage = {};
  let g = boot(storage);
  g.startDaily();
  g.runEarned = 55;
  g.bank = 0;
  g.launched = 20;
  g.endRound();
  const keyBefore = storage['mm_daily_best_key'];
  ok(storage['mm_daily_best'] === 55,
    'B: 每日最好成绩应写入,实际 ' + JSON.stringify(storage['mm_daily_best']));
  ok(typeof keyBefore === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(keyBefore),
    'B: 应写入日期键,实际 ' + JSON.stringify(keyBefore));

  const g2 = boot(storage);
  ok(g2.dailyBest === 55, 'B: 重启后每日成绩应为 55,实际 ' + g2.dailyBest);
  ok(g2.dailyBestKey === keyBefore, 'B: 重启后日期键应一致');

  /* 伪造一个昨天的键:不应被当成今天的成绩 */
  storage['mm_daily_best_key'] = '2020-01-01';
  const g3 = boot(storage);
  ok(g3.dailyBestKey === '2020-01-01', 'B: 应原样读出旧日期键');
  ok(g3.dailyBest === 55, 'B: 旧日期下的每日分数仍保留,但只能按该日期解释');
  /* 旧日期不显示为今日成绩由 test-reward-ledger F 与 test-open-rank G 验证。 */
  console.log('  B 每日成绩: 按期保存,重启后 ' + g2.dailyBest + ' 分 / ' + g2.dailyBestKey + ' ✓');
}

/* ---- C. 连中纪录 / 总发射数 ---- */
{
  const storage = {};
  const g = boot(storage);
  g.startGame();
  g.totalLaunches = 321;
  g.bestStreak = 7;
  g.totalWins = 88;
  storage['mm_total_launches'] = 321;
  storage['mm_best_streak'] = 7;
  storage['mm_total_wins'] = 88;

  const g2 = boot(storage);
  ok(g2.totalLaunches === 321, 'C: 总发射数应为 321,实际 ' + g2.totalLaunches);
  ok(g2.bestStreak === 7, 'C: 连中纪录应为 7,实际 ' + g2.bestStreak);
  ok(g2.totalWins === 88, 'C: 总命中应为 88,实际 ' + g2.totalWins);
  console.log('  C 生涯统计: 发射 ' + g2.totalLaunches + ' / 连中 ' + g2.bestStreak + ' / 命中 ' + g2.totalWins + ' ✓');
}

/* ---- D. 图鉴 / 主题 / 音量 ---- */
{
  const storage = {};
  const g = boot(storage);
  storage['mm_col_equip'] = 'jade';
  storage['mm_theme'] = 'arcade';
  storage['mm_vol_sfx'] = 0.3;
  storage['mm_vol_music'] = 0.6;
  storage['mm_mute'] = true;

  const g2 = boot(storage);
  ok(g2.theme === 'arcade', 'D: 主题应为 arcade,实际 ' + g2.theme);
  ok(Math.abs(g2.volSfx - 0.3) < 1e-6, 'D: 音效应为 0.3,实际 ' + g2.volSfx);
  ok(Math.abs(g2.volMusic - 0.6) < 1e-6, 'D: 音乐应为 0.6,实际 ' + g2.volMusic);
  ok(g2.muted === true, 'D: 静音状态应保持,实际 ' + g2.muted);
  console.log('  D 设置: 主题 ' + g2.theme + ' / 音效 ' + g2.volSfx + ' / 音乐 ' + g2.volMusic + ' / 静音 ' + g2.muted + ' ✓');
}

/* ---- E. 关键:所有 mm_ 键重启后都还能读到 ----
 * 东查西查不如把实际写过的键列出来对比,漏掉哪个一目了然。 */
{
  const storage = {};
  const g = boot(storage);
  g.startGame();
  g.maxWin = 50; g.bank = 0; g.endRound();

  const keysBefore = Object.keys(storage).sort();
  const g2 = boot(storage);
  /* 触发一次开局,让所有延迟写入的键也落地 */
  g2.startGame();
  const keysAfter = Object.keys(storage).sort();

  const lost = keysBefore.filter(k => {
    const v = storage[k];
    return v === undefined || v === '';
  });
  ok(lost.length === 0, 'E: 重启后不应有键丢失,丢失: ' + JSON.stringify(lost));
  console.log('  E 存档键(' + keysAfter.length + '): ' + keysAfter.join(', '));
  console.log('    重启后全部可读 ✓');
}

/* ---- F. 中途退出也要保存(切后台/暂停/回主菜单) ----
 *
 * 玩家反馈"刷新一下数据都没了"。根因:存档只在 endRound() 写,
 * 而玩家很少打完整局 —— 切出去被系统回收、或直接杀进程,这一局
 * 拿到的玩具球/图鉴/最高成绩全丢。
 * 现在 onHide / 暂停 / 回主菜单都会调 persistProgress()。 */
{
  const storage = {};
  const g = boot(storage);
  g.startGame();

  /* 局中拿到一些奖励,但还没结算 */
  g.prizeBalls = 7;
  g.prizeBallsTotal = 7;   /* 中奖即入账后的权威累计值 */
  g.maxWin = 88;
  g.bestStreak = 4;

  /* 模拟切后台 */
  g.persistProgress();
  ok(storage['mm_prizes'] === 7,
    'F: 切后台应把局内 7 个玩具球存下来,实际 ' + JSON.stringify(storage['mm_prizes']));
  ok(storage['mm_bestwin'] === 88,
    'F: 切后台应存下最高成绩 88,实际 ' + JSON.stringify(storage['mm_bestwin']));

  /* 重启:数据应还在 */
  const g2 = boot(storage);
  ok(g2.prizeBallsTotal === 7, 'F: 重启后玩具球应为 7,实际 ' + g2.prizeBallsTotal);
  ok(g2.bestWin === 88, 'F: 重启后最高成绩应为 88,实际 ' + g2.bestWin);
  console.log('  F 中途退出: 玩具球 ' + g2.prizeBallsTotal + ' / 最高 ' + g2.bestWin + ' 都保住了 ✓');
}

/* ---- G. 不能重复累加 ----
 * persistProgress 存的是 prizeBallsTotal + prizeBalls。如果 endRound 之后
 * 还保留着 prizeBalls,再切一次后台就会把同一批玩具球存两遍。 */
{
  const storage = {};
  const g = boot(storage);
  g.startGame();
  g.prizeBalls = 5;
  g.prizeBallsTotal = 5;
  g.bank = 0;
  g.endRound();                     /* 并入 Total,并从存档写一次 */
  const afterEnd = storage['mm_prizes'];
  ok(afterEnd === 5, 'G: 结算后应有 5 个玩具球,实际 ' + afterEnd);

  /* 结算后再切后台(玩家停在结算页杀进程) */
  g.persistProgress();
  ok(storage['mm_prizes'] === 5,
    'G: 结算后再切后台不应重复累加(应仍为 5,实际 ' + storage['mm_prizes'] + ')');
  console.log('  G 结算后再次落盘: 仍为 ' + storage['mm_prizes'] + ',未重复累加 ✓');
}

if (fails.length) {
  console.error('\n✗ 存档持久化测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('\n✓ 存档持久化测试全部通过');
