/* 奖励入账 / 结算展示 / 演示局隔离 回归测试(默认直接加载 src) */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const DIR = require('./test-target').DIR;
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

function boot(storage) {
  storage = storage || {};
  const texts = [];
  const hideCbs = [];
  let first = true;
  function canvas() {
    const c = { width: 750, height: 1334, style: {} };
    const ctx = new Proxy({}, {
      get(t, k) {
        if (k === 'fillText') return s => texts.push(String(s));
        if (k === 'measureText') return () => ({ width: 10 });
        if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() { } });
        if (k === 'createPattern') return () => ({});
        if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
        return () => { };
      },
      set() { return true; }
    });
    c.getContext = () => ctx;
    c.requestAnimationFrame = () => 0;
    c.addEventListener = () => { };
    c.removeEventListener = () => { };
    c.toTempFilePathSync = () => '';
    return c;
  }
  const sb = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() } };
  sb.wx = {
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 2, statusBarHeight: 20 }),
    getMenuButtonBoundingClientRect: () => ({ top: 48, bottom: 80, height: 32, width: 87, left: 281, right: 368 }),
    createCanvas: () => canvas(),
    createImage: () => ({ set src(v) { }, get src() { return ''; } }),
    getStorageSync: k => storage[k] !== undefined ? storage[k] : '',
    setStorageSync: (k, v) => { storage[k] = v; },
    removeStorageSync: k => { delete storage[k]; },
    onTouchStart() { }, onTouchMove() { }, onTouchEnd() { }, onTouchCancel() { },
    onHide: cb => hideCbs.push(cb), onShow() { },
    onAudioInterruptionBegin() { }, onAudioInterruptionEnd() { }, onWindowResize() { },
    getUpdateManager: () => ({ onUpdateReady() { }, applyUpdate() { } }),
    createInnerAudioContext: () => ({ play() { }, pause() { }, stop() { }, destroy() { }, onError() { }, onEnded() { }, onCanplay() { }, src: '', loop: false, volume: 1 }),
    loadSubpackage: o => { if (o && o.success) o.success(); return { onProgress() { }, then() { } }; },
    setUserCloudStorage() { },
    getOpenDataContext: () => ({ canvas: canvas(), postMessage() { } }),
    getLaunchOptionsSync: () => ({ scene: 1001 }),
    shareAppMessage() { }
  };
  sb.GameGlobal = sb; sb.globalThis = sb;
  const context = vm.createContext(sb);
  const loaded = {};
  sb.require = rel => {
    const abs = path.resolve(DIR, rel);
    if (loaded[abs]) return;
    loaded[abs] = true;
    vm.runInContext(fs.readFileSync(abs, 'utf8'), context, { filename: abs });
  };
  vm.runInContext(fs.readFileSync(path.join(DIR, 'game.js'), 'utf8'), context, { filename: 'game.js' });
  return { g: sb.MG.__game, MG: sb.MG, texts, storage,
    hide: () => hideCbs.forEach(cb => cb()) };
}

function win(h, mult) {
  const g = h.g;
  g.selIdx = Math.max(0, Math.min(4, (mult || 2) - 2));
  g.bank = 500;
  g.world.balls.length = 0;
  g.launcherCool = 0;
  g.launch(0.85);
  const ball = g.world.balls[0];
  const hole = g.board.holes.find(x => x.lit);
  if (!ball || !hole) throw new Error('无法构造中奖场景');
  ball.x = hole.cx; ball.y = g.board.floorY - 20;
  g.captureHole(ball);
}

/* A. 中途保存后放弃第一局,第二局奖励不能漏。 */
{
  const h = boot();
  h.g.startGame(); win(h, 2); win(h, 2);
  h.g.backToMenu();
  ok(h.storage.mm_prizes === 2, 'A1: 第一局中途保存应有 2 球');
  h.g.startGame(); win(h, 2); h.g.endRound();
  ok(h.g.prizeBallsTotal === 3 && h.storage.mm_prizes === 3,
    'A2: 两局 2+1 应累计为 3,实际内存/存档=' + h.g.prizeBallsTotal + '/' + h.storage.mm_prizes);
  const reboot = boot(h.storage);
  ok(reboot.g.prizeBallsTotal === 3, 'A3: 重启后仍应为 3');
}

/* A4. 正常连续结算、暂停后重开、直接重开都使用同一入账口径。 */
for (const variant of ['completed', 'pause', 'direct']) {
  const h = boot();
  h.g.startGame(); win(h, 2);
  if (variant === 'completed') h.g.endRound();
  else if (variant === 'pause') h.g._onPause();
  h.g.restartRound(); win(h, 2); h.g.endRound();
  ok(h.g.prizeBallsTotal === 2 && h.storage.mm_prizes === 2,
    'A4/' + variant + ': 两局各 1 球应累计 2,实际=' + h.g.prizeBallsTotal + '/' + h.storage.mm_prizes);
}

/* B. 结算和续命显示整局奖励,且只入账一次。 */
{
  const h = boot();
  h.g.startGame(); win(h, 6); win(h, 2);
  h.g.endRound();
  ok(h.g.prizeBalls === 2 && h.g.giftCards === 1, 'B1: 结算不能清空整局计数');
  ok(h.g.prizeBallsTotal === 2 && h.g.giftCardsTotal === 1, 'B2: 累计值应各入账一次');
  h.texts.length = 0; h.MG.ui.renderResult(h.g);
  ok(h.texts.some(t => t.indexOf('玩具球 ×2') >= 0 && t.indexOf('礼品卡 ×1') >= 0),
    'B3: 结算页应显示 ×2/×1,实际=' + h.texts.filter(t => t.indexOf('玩具球') >= 0).join('|'));
  h.g.persistProgress();
  ok(h.storage.mm_prizes === 2 && h.storage.mm_cards === 1, 'B4: 重复保存不能翻倍');
  h.g.reviveRound(); win(h, 6); h.g.endRound();
  ok(h.g.prizeBalls === 3 && h.g.giftCards === 2, 'B5: 续命后应保留续命前后整局奖励');
  ok(h.storage.mm_prizes === 3 && h.storage.mm_cards === 2, 'B6: 续命奖励只能追加一次');
}

/* C. 演示局关闭开关再 onHide,也不能污染正式存档。 */
{
  const h = boot();
  h.g.demoMode = true; h.g.startGame();
  win(h, 6); win(h, 6);
  h.g.backToMenu();
  h.g.toggleDemo();       /* 菜单里关闭演示 */
  h.hide();
  for (const k of ['mm_prizes', 'mm_cards', 'mm_bestwin', 'mm_total_wins', 'mm_total_launches']) {
    ok(h.storage[k] === undefined || Number(h.storage[k]) === 0,
      'C1: 演示后关闭开关并切后台不应写 ' + k + ',实际=' + h.storage[k]);
  }
  h.g.startGame(); win(h, 2); h.g.endRound();
  ok(h.storage.mm_prizes === 1 && h.g.bestWin === 2,
    'C2: 下一正式局应从干净状态开始,实际=' + h.storage.mm_prizes + '/' + h.g.bestWin);
}

/* D. 礼品卡是余额,消费后不能被整局计数复活。 */
{
  const h = boot();
  h.g.startGame(); win(h, 6); win(h, 6); win(h, 6);
  h.g.unlockOrSwitchTheme('neon');
  h.g.persistProgress();
  ok(h.g.giftCardsTotal === 0 && h.storage.mm_cards === 0,
    'D1: 解锁消费 3 卡后余额必须保持 0,实际=' + h.g.giftCardsTotal + '/' + h.storage.mm_cards);
  h.g.endRound(); h.g.persistProgress();
  ok(h.storage.mm_cards === 0, 'D2: 结算和重复保存不能重新加回已消费的卡');
}

/* E. 中途已保存最高纪录,结算仍要显示新纪录。 */
{
  const h = boot();
  h.g.startGame(); win(h, 6);
  h.g.persistProgress();
  h.g.endRound();
  ok(h.g.newRecord === true, 'E: persist 提前更新 bestWin 不应吃掉新纪录徽章');
}

/* F. 主域今日显示必须核对日期。 */
{
  const h = boot();
  h.g.openRank(); h.g.rankTab = 'daily_best';
  h.g.dailyBest = 99; h.g.dailyBestKey = '2020-01-01';
  h.texts.length = 0; h.MG.ui.renderRank(h.g);
  ok(!h.texts.some(t => t.indexOf('今日最好 +99') >= 0), 'F1: 昨天成绩不能显示为今日最好');
  ok(h.texts.some(t => t.indexOf('今日还没打') >= 0), 'F2: 昨天成绩应显示为今日未打');

  const d = boot(); d.g.startDaily();
  d.g.dailyKey = '2026-01-01'; d.g.dailyBestKey = '2026-01-01'; d.g.dailyBest = 55;
  d.g.state = 'result'; d.g.roundEnded = true;
  d.texts.length = 0; d.MG.ui.renderResult(d.g);
  ok(d.texts.some(t => t.indexOf('2026-01-01 最好 +55') >= 0),
    'F3: 跨天结算应标注挑战日期,实际=' + d.texts.filter(t => t.indexOf('最好') >= 0).join('|'));
  ok(d.texts.some(t => t.indexOf('2026-01-01 挑战结束') >= 0)
    && !d.texts.some(t => t.indexOf('今日挑战结束') >= 0),
    'F4: 跨天结算标题也应使用挑战日期,不能写今日,实际=' + d.texts.filter(t => t.indexOf('结束') >= 0).join('|'));
}

/* G. 每日成绩不污染生涯最高单次(含回菜单后再 onHide),每日权威奖励可重启恢复。 */
{
  const h = boot();
  h.g.startDaily();
  win(h, 6);
  h.g.endRound();
  ok(h.g.bestWin === 0 && h.storage.mm_bestwin === undefined,
    'G1: 每日结算不得写生涯最高单次,实际=' + h.g.bestWin + '/' + h.storage.mm_bestwin);
  ok(h.g.prizeBallsTotal === 1 && h.g.giftCardsTotal === 1
    && h.storage.mm_prizes === 1 && h.storage.mm_cards === 1,
    'G2: 每日局奖励也应入权威存档一次');
  h.g.backToMenu();
  h.hide();
  ok(h.g.bestWin === 0 && h.storage.mm_bestwin === undefined,
    'G3: 每日结算后回菜单再切后台不得把 maxWin 写成生涯纪录');
  const reboot = boot(h.storage);
  ok(reboot.g.prizeBallsTotal === 1 && reboot.g.giftCardsTotal === 1,
    'G4: 重启后每日局获取的玩具球/礼品卡应保留');
}

/* H. newRecord 不能跨局残留,每日 0 分不能标成新纪录。 */
{
  const h = boot();
  h.g.startGame(); win(h, 6); h.g.endRound();
  ok(h.g.newRecord === true, 'H1 前置: 常规局破纪录应显示新纪录');
  h.g.backToMenu();
  h.g.demoMode = true; h.g.startGame();
  ok(h.g.newRecord === false, 'H2: 开演示局必须清掉上一局的 newRecord');
  h.g.endRound();
  ok(h.g.newRecord === false, 'H3: 演示结算不得显示上一局的新纪录');
  h.g.backToMenu(); h.g.demoMode = false; h.g.startDaily();
  ok(h.g.newRecord === false, 'H4: 开每日局必须清掉上一局的 newRecord');

  const z = boot();
  z.g.startDaily(); z.g.runEarned = 0; z.g.endRound();
  ok(z.g.dailyNewRecord === false, 'H5: 每日 0 分不应标记新纪录');
  z.texts.length = 0; z.MG.ui.renderResult(z.g);
  ok(!z.texts.some(t => t.indexOf('新纪录') >= 0), 'H6: 每日 0 分结算页不能出现新纪录徽章');
}

/* I. 演示/每日局中侧边栏复访不得改余额或写存档,留到下一常规局发放。 */
{
  const demo = boot();
  demo.g.demoMode = true; demo.g.startGame();
  const demoBank = demo.g.bank;
  demo.g._pendingSidebarBonus = true;
  demo.g.grantSidebarBonus();
  ok(demo.g.bank === demoBank && demo.storage.mm_sidebar_date === undefined,
    'I1: 演示局中侧边栏复访不能加珠或写 mm_sidebar_date');
  ok(demo.g._pendingSidebarBonus === true, 'I2: 演示局不消费复访奖励标记');
  demo.g.backToMenu(); demo.g.demoMode = false; demo.g.startGame();
  ok(demo.storage.mm_sidebar_date !== undefined && demo.g.bank >= 35,
    'I3: 演示结束后下一常规局应正常发放复访 +10(以及开局补给),实际 bank=' + demo.g.bank);

  const daily = boot();
  daily.g.startDaily();
  const dailyBank = daily.g.bank;
  daily.g._pendingSidebarBonus = true;
  daily.g.grantSidebarBonus();
  ok(daily.g.bank === dailyBank && daily.storage.mm_sidebar_date === undefined,
    'I4: 每日挑战中侧边栏复访不得改变固定起始余额或写存档');
  ok(daily.g._pendingSidebarBonus === true, 'I5: 每日挑战不消费复访奖励标记');
  daily.g.backToMenu(); daily.g.startGame();
  ok(daily.storage.mm_sidebar_date !== undefined && daily.g.bank >= 35,
    'I6: 每日结束后下一常规局应正常发放复访奖励,实际 bank=' + daily.g.bank);
}

if (fails.length) {
  console.error('\n✗ 奖励入账测试失败 ' + fails.length + ' 项:');
  fails.forEach(f => console.error('  - ' + f));
  process.exit(1);
}
console.log('✓ 奖励入账 / 结算续命 / 演示隔离 / 礼品卡余额 / 跨天显示全部通过');
