/* 版本号必须可见 回归测试
 *
 * 背景:修排行榜改了五六轮,每次都说"修好了",但玩家看到的还是老样子 ——
 * 因为界面上没有任何办法分辨"手机上跑的到底是哪个包"。
 * 只要版本号不可见,一切"已修复"的结论都无法验证。
 *
 * 本测试保证:
 *   A. 菜单页画出 v<版本号>
 *   B. 排行榜页画出 v<版本号>
 *   C. 版本号来自 MG.config.VERSION(构建时可注入),不是写死在绘制里
 *   D. 排行榜页同时印出共享画布真实尺寸 —— 压扁问题的现场证据
 *   E. dist 构建产物里版本号已被注入成真实版本(不是 dev)
 *
 * 用法: node tools/test-version-tag.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { ROOT, TARGET } = require('./test-target');
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

/* ---- 一个能记录所有 fillText 的最小 canvas 环境 ---- */
function makeSinkCtx(sink, canvas) {
  return new Proxy({}, {
    get(t, k) {
      if (k === 'canvas') return canvas;
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'fillText') {
        return (txt, x, y) => { sink.push({ t: String(txt), x: x, y: y }); };
      }
      if (k === 'createRadialGradient' || k === 'createLinearGradient') {
        return () => ({ addColorStop() { } });
      }
      return () => { };
    },
    set(t, k, v) { t[k] = v; return true; }
  });
}

/* 加载全部源码(和浏览器 index.html 同序),返回 MG */
function boot(version) {
  const sink = [];
  const canvas = { width: 750, height: 1334 };
  canvas.getContext = () => makeSinkCtx(sink, canvas);

  const sb = { console, Math, Date, JSON, parseInt, parseFloat, isNaN };
  sb.globalThis = sb;
  sb.window = undefined;
  sb.requestAnimationFrame = () => 0;
  sb.cancelAnimationFrame = () => { };
  sb.setTimeout = () => 0;

  const order = [
    'src/core/util.js', 'src/platform/platform.js', 'src/core/audio.js',
    'src/game/agebadge.js', 'src/game/music.js', 'src/core/physics.js',
    'src/game/config.js', 'src/game/collection.js', 'src/game/entities.js',
    'src/game/board.js', 'src/game/fx.js', 'src/game/ui.js',
    'src/game/renderer.js', 'src/game/marble-game.js'
  ];
  const ctx = vm.createContext(sb);
  for (const rel of order) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }
  if (version) sb.MG.config.VERSION = version;
  return { MG: sb.MG, sink, canvas, sb };
}

/* 造一个最小 game 对象,够 ui 层渲染用 */
function makeGame(MG, sink, canvas) {
  const ctx = canvas.getContext();
  return {
    ctx: ctx, view: { W: 750, H: 1334 }, time: 0,
    platform: {
      name: 'wechat', storage: { get: () => 0, set: () => { } },
      getSharedCanvas: () => ({ width: 600, height: 520 }),
      postOpenData: () => { }, createOffscreen: null
    },
    frameButtons: [],
    bestWin: 42, prizeBallsTotal: 7, giftCardsTotal: 0, dailyBest: 0,
    totalLaunches: 10, totalWins: 3, bestStreak: 2, rankTab: 'best_win',
    demoMode: false, ageBadge: null, ageBadgeLoading: false, ageBadgeFailed: false,
    _rankW: 0, _rankH: 0, _rankBox: null,
    theme: 'min', collection: null,
    /* renderMenu/renderRank 会调这些,给个空实现 */
    themeLabel: function () { return '极简'; },
    _onToggleTheme: function () { }, _onDemo: function () { },
    _onCloseSubmenu: function () { }, _onRankTabBest: function () { },
    _onRankTabPrizes: function () { }, _onRankTabDaily: function () { },
    _onStart: function () { }, _onCollection: function () { },
    _onRank: function () { }, _onMute: function () { },
    _onMusic: function () { }, _onHome: function () { },
    demoAvailable: true, muted: false, musicOn: false
  };
}

/* A. 菜单页出现版本号 */
{
  const { MG, sink, canvas } = boot('9.9.9');
  const game = makeGame(MG, sink, canvas);
  sink.length = 0;
  MG.ui.renderMenu(game, false);
  const texts = sink.map(s => s.t);
  const has = texts.some(t => /v9\.9\.9/.test(t));
  ok(has, 'A: 菜单页必须画出 v9.9.9,实际文本: ' + texts.filter(t => /v\d/.test(t)).join(' | '));
  console.log('  A 菜单页显示版本号 ✓');
}

/* B. 排行榜页出现版本号 */
{
  const { MG, sink, canvas } = boot('9.9.9');
  const game = makeGame(MG, sink, canvas);
  sink.length = 0;
  MG.ui.renderRank(game);
  const texts = sink.map(s => s.t);
  ok(texts.some(t => /v9\.9\.9/.test(t)),
    'B: 排行榜页必须画出 v9.9.9,实际: ' + texts.filter(t => /v\d/.test(t)).join(' | '));
  console.log('  B 排行榜页显示版本号 ✓');
}

/* C. 版本号取自 config(注入才能生效),不是写死 */
{
  const { MG, sink, canvas } = boot('7.7.7');
  const game = makeGame(MG, sink, canvas);
  sink.length = 0;
  MG.ui.renderRank(game);
  const texts = sink.map(s => s.t);
  ok(texts.some(t => /v7\.7\.7/.test(t)), 'C: 换版本号后应显示 v7.7.7');
  console.log('  C 版本号来自 MG.config.VERSION ✓');
}

/* D. 排行榜页印出共享画布尺寸(压扁排查证据) */
{
  const { MG, sink, canvas } = boot('1.0.0');
  const game = makeGame(MG, sink, canvas);
  /* 模拟画布尺寸错误:主域框是 600x520,画布却是 600x875 */
  game.platform.getSharedCanvas = () => ({ width: 600, height: 875 });
  sink.length = 0;
  MG.ui.renderRank(game);
  const texts = sink.map(s => s.t);
  const tag = texts.find(t => /600x875|600×875/.test(t));
  ok(!!tag, 'D: 排行榜页必须印出画布真实尺寸(600x875),实际: ' + texts.filter(t => /画布/.test(t)).join(' | '));
  console.log('  D 排行榜印出画布真实尺寸 ✓  →', tag);
}

/* E. dist 产物里版本号已注入 */
if (TARGET === 'src') {
  console.log('  E 跳过(MG_TEST_TARGET=src,不检查 dist 构建产物)');
} else {
  const cfgPath = path.join(ROOT, 'dist', TARGET, 'src', 'game', 'config.js');
  if (fs.existsSync(cfgPath)) {
    const src = fs.readFileSync(cfgPath, 'utf8');
    const m = src.match(/VERSION:\s*'([^']*)'/);
    const b = src.match(/BUILD_AT:\s*'([^']*)'/);
    ok(m && m[1] && m[1] !== 'dev',
      'E: dist 里 VERSION 必须是真实版本,实际 ' + (m ? m[1] : '未找到'));
    ok(b && b[1], 'E: dist 里 BUILD_AT 必须有值');
    console.log('  E dist 版本 = v' + (m && m[1]) + ' · ' + (b && b[1]) + ' ✓');

    /* src 里必须是 dev:否则浏览器调试时会被误认为构建产物 */
    const srcCfg = fs.readFileSync(path.join(ROOT, 'src', 'game', 'config.js'), 'utf8');
    const sm = srcCfg.match(/VERSION:\s*'([^']*)'/);
    ok(sm && sm[1] === 'dev', 'E: src 里 VERSION 应保持 dev,实际 ' + (sm && sm[1]));
    console.log('  E src 保持 dev ✓');
  } else {
    console.log('  E 跳过(没有 dist 构建产物)');
  }
}

if (fails.length) {
  console.error('\n✗ 版本号测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('\n✓ 版本号测试全部通过');
