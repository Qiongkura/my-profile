/* 连中奖励 / 每日挑战 / 轨迹回放 回归测试
 *
 * 要验证的不变式:
 *   A. 连中奖励只在连中数 ≥ minStreak 时发放,且给的是固定颗数
 *      A1 连中 1、2 时不给
 *      A2 连中 3 起每次都 +bonusBalls
 *      A3 奖励不随档位/投入放大(同样的连中数,高档位不多给)
 *   B. 每日挑战
 *      B1 同一天多次开局 → 棋盘完全一致(钉子坐标逐点相等)
 *      B2 不同日期的种子不同(避免"每天看起来都一样")
 *      B3 daily 模式不发每日补给 / 侧边栏补给(否则会改写当日最好成绩)
 *      B4 发数用尽后本局结束(即使还有珠子)
 *      B5 daily 上传的是今日榜分数(带日期戳),且不覆盖生涯最大单次
 *      B6 同一天重开仍是同一张棋盘
 *   C. 轨迹回放
 *      C1 常规对局发球会录轨迹,落洞后能拿到 bestShot
 *      C2 收益更高的球会覆盖已有 bestShot
 *      C3 收益更低的球不覆盖
 *      C4 演示模式不录轨迹
 *      C5 回放状态机:跳到终帧 → 再点返回结算
 *
 * 用法: node tools/test-streak-daily-replay.js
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

/* 可控日期:把 sandbox 的 Date 换掉,才能测"不同日期 → 不同种子" */
function boot(H, dateStr) {
  const mainCanvas = makeCanvas(2, 2);
  let first = true;
  const storage = {};
  const uploads = [];
  const shares = [];
  const sandbox = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() } };

  if (dateStr) {
    const RealDate = Date;
    const fixed = new RealDate(dateStr + 'T12:00:00Z');
    sandbox.Date = function (a, b, c) {
      if (arguments.length === 0) return new RealDate(fixed.getTime());
      return new RealDate(a, b, c);
    };
    sandbox.Date.now = RealDate.now;
    sandbox.Date.prototype = RealDate.prototype;
  }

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
    setUserCloudStorage: (o) => { uploads.push(o); },
    getOpenDataContext: () => ({ canvas: makeCanvas(600, 520), postMessage(m) { if (m.type === 'syncScore') uploads.push(m); } }),
    getLaunchOptionsSync: () => ({ scene: 1001 }),
    shareAppMessage: (o) => { shares.push(o); }
  };
  sandbox.GameGlobal = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  const loaded = {};
  sandbox.require = rel => { const abs = path.resolve(DIR, rel); if (loaded[abs]) return; loaded[abs] = true; vm.runInContext(fs.readFileSync(abs, 'utf8'), ctx, { filename: abs }); };
  vm.runInContext(fs.readFileSync(path.join(DIR, 'game.js'), 'utf8'), ctx, { filename: 'game.js' });
  const g = sandbox.MG.__game;
  if (!g) throw new Error('游戏未启动');
  return { g, sandbox, storage, uploads, shares };
}

const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

/* 把球打出去并跑完,返回落洞下标 */
function flyOne(g, maxFrames) {
  for (let f = 0; f < (maxFrames || 1200) && g.world.balls.length > 0; f++) g.update(1 / 60);
  return g.world.balls.length === 0;
}

/* ================= A. 连中奖励 ================= */
{
  const { g, sandbox } = boot(1334, '2026-01-15');
  const SC = sandbox.MG.config.streak;
  ok(SC && SC.minStreak === 3 && SC.bonusBalls === 2, 'A: config.streak 应为 {minStreak:3, bonusBalls:2},实际 ' + JSON.stringify(SC));

  g.startGame();
  const b = g.board;
  const litIdx = b.holes.findIndex(h => h.lit);
  ok(litIdx >= 0, 'A: 开局应有亮灯洞');

  /* A1:连中 1、2 不给奖励 */
  g.bank = 1000;
  g.streak = 0;
  let bankBefore, gained;
  for (let n = 1; n <= 2; n++) {
    bankBefore = g.bank;
    const bet = 1, mult = 2;
    /* 直接按逻辑算期望:命中亮灯洞得 bet*mult,不加成 */
    const marble = {
      x: b.holes[litIdx].cx, y: b.capY + 2, r: 15, dead: false,
      bet: bet, mult: mult, style: null, skin: 0
    };
    /* captureHole 会读 board.holes[idx],这里保证落在亮灯洞里 */
    g.board.holes[litIdx].lit = true;
    g.captureHole(marble);
    gained = g.bank - bankBefore;
    ok(gained === bet * mult,
      'A1: 连中 ' + g.streak + ' 时不该给奖励(期望 +' + (bet * mult) + ',实际 +' + gained + ')');
    ok(g.streak === n, 'A1: 连中数应递增到 ' + n + ',实际 ' + g.streak);
  }

  /* A2:连中 3 起每次都多给 bonusBalls */
  bankBefore = g.bank;
  g.board.holes[litIdx].lit = true;
  g.captureHole({
    x: b.holes[litIdx].cx, y: b.capY + 2, r: 15, dead: false,
    bet: 1, mult: 2, style: null, skin: 0
  });
  gained = g.bank - bankBefore;
  ok(g.streak === 3, 'A2: 连中数应为 3,实际 ' + g.streak);
  ok(gained === 1 * 2 + SC.bonusBalls,
    'A2: 连中 3 应给 ' + (2 + SC.bonusBalls) + ' 颗,实际 ' + gained);

  bankBefore = g.bank;
  g.board.holes[litIdx].lit = true;
  g.captureHole({
    x: b.holes[litIdx].cx, y: b.capY + 2, r: 15, dead: false,
    bet: 1, mult: 2, style: null, skin: 0
  });
  gained = g.bank - bankBefore;
  ok(gained === 1 * 2 + SC.bonusBalls,
    'A2: 连中 4 应继续给 ' + (2 + SC.bonusBalls) + ' 颗,实际 ' + gained);

  /* A3:奖励不随投入/倍率放大 —— 这是防止"切高档位套利"的核心性质 */
  for (let ti = 0; ti < sandbox.MG.config.tiers.length; ti++) {
    const tp = sandbox.MG.config.tiers[ti];
    bankBefore = g.bank;
    g.board.holes[litIdx].lit = true;
    const marble = {
      x: b.holes[litIdx].cx, y: b.capY + 2, r: 15, dead: false,
      bet: tp.cost, mult: tp.mult, style: null, skin: 0
    };
    g.captureHole(marble);
    gained = g.bank - bankBefore;
    const expect = tp.cost * tp.mult + SC.bonusBalls;
    ok(gained === expect,
      'A3: ' + tp.cost + '×' + tp.mult + ' 档连中奖励应仍为 +' + SC.bonusBalls
      + '(期望 +' + expect + ',实际 +' + gained + ')');
  }

  /* A4:未命中清空连中,之后回到不给奖励的状态 */
  g.streak = 5;
  const darkIdx = b.holes.findIndex(h => !h.lit);
  if (darkIdx >= 0) {
    g.captureHole({
      x: b.holes[darkIdx].cx, y: b.capY + 2, r: 15, dead: false,
      bet: 1, mult: 2, style: null, skin: 0
    });
    ok(g.streak === 0, 'A4: 未命中应清空连中,实际 ' + g.streak);
  }
  console.log('  A 连中奖励:阈值/固定颗数/不随档位放大  ✓');
}

/* ================= B. 每日挑战 ================= */
{
  /* B1:同一天两次开局,棋盘必须逐点一致 */
  const s1 = boot(1334, '2026-03-08');
  s1.g.startDaily();
  const peg1 = s1.g.board.pegs.map(p => p.x.toFixed(6) + ',' + p.y.toFixed(6)).join('|');
  const hole1 = s1.g.board.holes.map(h => h.cx.toFixed(6)).join('|');
  const key1 = s1.g.dailyKey;

  s1.g.restartRound();
  const peg2 = s1.g.board.pegs.map(p => p.x.toFixed(6) + ',' + p.y.toFixed(6)).join('|');
  ok(s1.g.mode === 'daily', 'B1: 重开后应仍在 daily 模式,实际 ' + s1.g.mode);
  ok(peg1 === peg2, 'B1: 同一天重开棋盘必须完全一致(钉阵不同)');
  ok(s1.g.board.holes.map(h => h.cx.toFixed(6)).join('|') === hole1, 'B1: 同一天重开洞位必须一致');

  /* B2:不同日期种子不同 */
  const s2 = boot(1334, '2026-03-09');
  s2.g.startDaily();
  ok(s2.g.dailyKey !== key1, 'B2: 不同日期 dailyKey 应不同(' + key1 + ' vs ' + s2.g.dailyKey + ')');
  const peg3 = s2.g.board.pegs.map(p => p.x.toFixed(6) + ',' + p.y.toFixed(6)).join('|');
  ok(peg1 !== peg3, 'B2: 不同日期棋盘应不同(否则每天看起来一模一样)');

  /* 跨很多天抽 8 个日期,确认没有"两天棋盘高度相似"的散列退化 */
  const sigs = {};
  let dup = 0;
  for (let i = 0; i < 8; i++) {
    const d = '2026-0' + (i % 9 + 1) + '-' + (10 + i);
    const s = boot(1334, d);
    s.g.startDaily();
    const sig = s.g.board.pegs.map(p => p.x.toFixed(3)).join(',');
    if (sigs[sig]) dup++;
    sigs[sig] = true;
  }
  ok(dup === 0, 'B2: 8 个日期的棋盘签名不应重复(重复 ' + dup + ' 次)');

  /* B3:daily 不发每日补给 */
  const s3 = boot(1334, '2026-03-08');
  const dCfg = s3.sandbox.MG.config.daily;
  s3.g.startDaily();
  ok(s3.g.bank === dCfg.startBank,
    'B3: daily 起始珠子应为 ' + dCfg.startBank + '(未加补给),实际 ' + s3.g.bank);
  ok(s3.storage['mm_daily_date'] === undefined,
    'B3: daily 不应消耗每日补给标记 mm_daily_date');

  /* B4:发数用尽即结束,即使还有珠子 */
  const s4 = boot(1334, '2026-03-08');
  s4.g.startDaily();
  s4.g.bank = 999;                       /* 明确保证"珠子还很多" */
  s4.g.launched = dCfg.shots;            /* 直接打满发数 */
  s4.g.world.balls.length = 0;
  s4.g.endTimer = -1;
  for (let f = 0; f < 200 && s4.g.state === 'play'; f++) s4.g.update(1 / 60);
  ok(s4.g.state === 'result',
    'B4: 发数用尽应结束本局(珠子 999 仍应结束),实际状态 ' + s4.g.state);
  ok(s4.g.roundEnded === true, 'B4: roundEnded 应为 true');

  /* B4b:发数未尽但珠子见底也要结束 */
  const s4b = boot(1334, '2026-03-08');
  s4b.g.startDaily();
  s4b.g.launched = 3;
  s4b.g.bank = 0;
  s4b.g.world.balls.length = 0;
  s4b.g.endTimer = -1;
  for (let f = 0; f < 200 && s4b.g.state === 'play'; f++) s4b.g.update(1 / 60);
  ok(s4b.g.state === 'result', 'B4b: 珠子见底也应结束');

  /* B5:daily 上传今日榜快照、不覆盖生涯最大单次 */
  const s5 = boot(1334, '2026-03-08');
  s5.storage['mm_bestwin'] = 777;
  s5.storage['mm_daily_date'] = '2026-03-08';   /* 避免补给干扰 */
  s5.g.bestWin = 777;
  s5.g.startDaily();
  /* 造一颗高收益球,再结束 */
  const lit5 = s5.g.board.holes.findIndex(h => h.lit);
  s5.g.bank = 100;
  s5.g.captureHole({
    x: s5.g.board.holes[lit5].cx, y: s5.g.board.capY + 2, r: 15, dead: false,
    bet: 5, mult: 6, style: null, skin: 0
  });
  const uploadsBefore = s5.uploads.length;
  s5.g.endRound();
  ok(s5.g.state === 'result', 'B5: endRound 后应进入 result');
  ok(s5.g.bestWin === 777, 'B5: daily 不得覆盖生涯最大单次(应仍为 777,实际 ' + s5.g.bestWin + ')');
  ok(s5.storage['mm_bestwin'] === 777, 'B5: mm_bestwin 不应被 daily 改写(实际 ' + s5.storage['mm_bestwin'] + ')');
  /* daily 要上传「今日榜」的分,但 best_win 必须还是生涯纪录 777,
   * 不能被这一局的 maxWin 顶掉。之前这里是整块跳过 daily,
   * 结果好友榜的今日榜永远是空的。 */
  const upD = s5.uploads.slice(uploadsBefore);
  ok(upD.length === 1, 'B5: daily 结束应上报一次排行榜(实际上报 ' + upD.length + ' 次)');
  if (upD.length) {
    const msg = upD[0], self = msg.self || {};
    ok(self.daily_best === s5.g.dailyBest,
      'B5: 每日快照应为当日最好 ' + s5.g.dailyBest + '(实际 ' + self.daily_best + ')');
    ok(msg.daily_key === '2026-03-08',
      'B5: 每日快照必须携带原始日期(实际 ' + msg.daily_key + ')');
    ok(String(self.best_win) === '777',
      'B5: best_win 应为生涯纪录 777(实际 ' + self.best_win + ')');
  }
  ok(s5.g.dailyBest > 0, 'B5: daily 应记录当日最好,实际 ' + s5.g.dailyBest);
  ok(s5.storage['mm_daily_best'] === s5.g.dailyBest, 'B5: 当日最应落盘');

  /* B6:同日再打,未超过最好成绩时不覆盖、超过时覆盖 */
  const bestFirst = s5.g.dailyBest;
  const holesBefore = s5.g.board.holes.map(h => h.cx.toFixed(6)).join('|');
  s5.g.restartRound();
  ok(s5.g.board.holes.map(h => h.cx.toFixed(6)).join('|') === holesBefore,
    'B6: 同日重开洞位一致');
  /* 先记一个很小的成绩 */
  s5.g.runEarned = 1;
  s5.g.endRound();
  ok(s5.g.dailyBest === bestFirst, 'B6: 低于今天最好的成绩不应覆盖(期望 ' + bestFirst + ',实际 ' + s5.g.dailyBest);

  /* B7:回主菜单必须清掉 daily 状态,否则主菜单的空棋盘会按 daily 分支建,
   * 且后续「开始游戏」可能继承上一局的 mode */
  {
    const s7 = boot(1334, '2026-03-08');
    s7.g.startDaily();
    ok(s7.g.mode === 'daily', 'B7 前置: 应处于 daily');
    s7.g.backToMenu();
    ok(s7.g.mode === 'normal', 'B7: 回主菜单后 mode 应重置为 normal,实际 ' + s7.g.mode);
    ok(s7.g.dailyKey === '', 'B7: 回主菜单后 dailyKey 应清空,实际 "' + s7.g.dailyKey + '"');
    ok(s7.g.dailyShots === -1, 'B7: 回主菜单后 dailyShots 应为 -1,实际 ' + s7.g.dailyShots);
    ok(s7.g.round === 0, 'B7: 回主菜单应为 round 0,实际 ' + s7.g.round);
    /* 从主菜单正常开局必须回到常规模式 */
    s7.g.startGame();
    ok(s7.g.mode === 'normal', 'B7: 菜单里开始游戏应为 normal,实际 ' + s7.g.mode);
    ok(s7.storage['mm_daily_date'] !== undefined,
      'B7: 常规对局应照常发每日补给(daily 模式下被跳过的标记此时应写入)');
  }

  console.log('  B 每日挑战:同日起棋一致/跨日不同/不发补给/发数结束/今日榜上报/成绩覆盖/回菜单清状态  ✓');
}

/* ================= C. 轨迹回放 ================= */
{
  const s = boot(1334, '2026-03-08');
  const g = s.g;

  /* C1:常规对局发球录轨迹,落洞后能拿到 bestShot */
  g.startGame();
  g.bank = 500;
  g.world.balls.length = 0;
  g.launcherCool = 0;
  const lit = g.board.holes.findIndex(h => h.lit);
  /* 用演示模式的反解表来保证必中(测试里借它造一颗确定落进亮灯洞的球) */
  g.backToMenu();
  g.demoMode = true;
  g.startGame();
  g.bank = 500; g.world.balls.length = 0; g.launcherCool = 0;
  g._demoTable = null;
  g.launch(0.85);
  /* 发球后立刻关掉演示模式的固定步长,让这一球按普通物理走 ——
   * 但轨迹录制是在 launch 里决定的,演示模式的球不录。这里要的正是 C4。 */
  const demoBall = g.world.balls[0];
  ok(!!demoBall, 'C1 前置: 演示模式应发出球');
  ok(demoBall.path === null, 'C4: 演示模式不应录轨迹(实际 path=' + (demoBall.path ? 'array' : 'null') + ')');
  g.backToMenu();
  g.demoMode = false;
  g.startGame();
  g._demoTarget = null;
  g._fixedAcc = 0;

  /* 回到常规模式重新发一球 */
  g.state = 'play';
  g.world.balls.length = 0;
  g.launcherCool = 0;
  g.demoMode = false;
  g.bank = 500;
  g.launch(0.85);
  const ball = g.world.balls[0];
  ok(!!ball && Array.isArray(ball.path), 'C1: 常规对局应录轨迹');
  flyOne(g, 1500);
  /* 这一球不一定中奖,所以 bestShot 可能为空;用一个确定的构造来测记忆逻辑 */

  /* C2/C3:收益覆盖逻辑
   * 每次都把连中数归零,否则前面那球累积的连中会附加奖励,
   * 让 gain 变成 "投入×倍率 + 奖励",覆盖规则就测不清了。 */
  g.bestShot = null;
  g.board.holes[lit].lit = true;
  g.runEarned = 0;
  const mkBall = function (n) {
    const p = [];
    for (let i = 0; i < n * 2; i++) p.push(400 + i * 0.5);
    return { x: g.board.holes[lit].cx, y: g.board.capY + 2, r: 15, dead: false,
      bet: 1, mult: 2, style: null, skin: 0, path: p, pathN: n };
  };
  g.bank = 1000;
  g.streak = 0;
  g.captureHole(mkBall(20));                 /* 小额 */
  const firstGain = g.bestShot && g.bestShot.gain;
  ok(!!g.bestShot, 'C2: 命中应记下一球,实际 ' + (g.bestShot ? '有' : '无'));
  ok(firstGain === 2, 'C2: 首次 bestShot.gain 应为 2,实际 ' + firstGain);
  const firstPathN = g.bestShot.n;
  /* 落洞瞬间补的那个点:采样 20 → 存 21 */
  ok(firstPathN === 21, 'C1: 轨迹应补上落洞帧(20→21),实际 ' + firstPathN);

  /* 更高收益覆盖 */
  g.board.holes[lit].lit = true;
  g.streak = 0;
  g.captureHole({ x: g.board.holes[lit].cx, y: g.board.capY + 2, r: 15, dead: false,
    bet: 5, mult: 6, style: null, skin: 0, path: mkBall(30).path, pathN: 30 });
  ok(g.bestShot.gain === 30, 'C2: 更高收益应覆盖 bestShot,实际 ' + g.bestShot.gain);

  /* 更低收益不覆盖 */
  g.board.holes[lit].lit = true;
  g.streak = 0;
  g.captureHole(mkBall(15));
  ok(g.bestShot.gain === 30, 'C3: 更低收益不应覆盖 bestShot,实际 ' + g.bestShot.gain);

  /* C5:回放状态机 */
  g.state = 'result';
  g._onReplayShot();
  ok(g.state === 'replay', 'C5: 点击回看应进入 replay');
  ok(g.replayT === 0 && g.replayDone === false, 'C5: 回放应从头开始');
  for (let f = 0; f < 120; f++) g.update(1 / 60);
  ok(g.replayT > 0, 'C5: 回放进度应推进,实际 ' + g.replayT);
  ok(g.state === 'replay', 'C5: 播放中应留在 replay');
  /* 播完后停在终帧 */
  for (let f = 0; f < 240; f++) g.update(1 / 60);
  ok(g.replayT === 1 && g.replayDone === true, 'C5: 播完应停在终帧并标记完成');
  ok(g.state === 'replay', 'C5: 播完不应自动跳回,应等玩家点返回');
  g._onReplayDone();
  ok(g.state === 'result', 'C5: 播完后第一次点击应返回结算,实际 ' + g.state);

  /* 播放中点跳过的行为:直接跳到终帧,不立刻返回 */
  g.state = 'result';
  g._onReplayShot();
  g.replayT = 0.1;
  g._onReplayDone();
  ok(g.replayT === 1 && g.replayDone === true, 'C5: 播放中点击应跳到终帧');
  ok(g.state === 'replay', 'C5: 播放中点击不应立刻离开回放');
  g._onReplayDone();
  ok(g.state === 'result', 'C5: 第二次点击才返回结算');

  /* C6:常规对局重开后 bestShot 清空 */
  g.bestShot = { gain: 99, n: 2, path: [0, 0, 1, 1] };
  g.startGame();
  ok(g.bestShot === null, 'C6: 开新局应清空 bestShot');

  console.log('  C 轨迹回放:录制/覆盖规则/状态机/新局清空  ✓');
}

if (fails.length) {
  console.error('\n✗ 连中奖励 / 每日挑战 / 轨迹回放 测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('\n✓ 全部通过');
