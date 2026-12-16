/* 端到端:主域采样区域必须与开放数据域的等比缩放一致
 *
 * 1.2.10 真机截图证明:共享画布改不动尺寸,停在屏幕像素(402×874)。
 * 两个域各算一遍缩放系数 k = min(画布/目标),主域只采样 k 缩放后
 * 那一块矩形,贴满目标框 —— 不能传消息(可能丢、且每帧太重)。
 *
 * 本测试真跑 renderRank,拦截 drawImage 实参:
 *   A. 画布 402×874(真机现场)→ 采样 402×348
 *   B. 画布 600×520(尺寸可改)→ k=1,采样 600×520
 *   C. 画布 900×520(只有宽度更大)→ k=1,采样 600×520(不能采样超宽)
 *   D. 画布 300×260(都比目标小)→ k=0.5,采样 300×260
 *
 * 用法: node tools/test-rank-blit.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

function makeCtx(rec) {
  return new Proxy({}, {
    get(t, k) {
      if (k === 'canvas') return { width: 750, height: 1334 };
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'drawImage') {
        return function () { rec.push(Array.prototype.slice.call(arguments)); };
      }
      if (k === 'createRadialGradient' || k === 'createLinearGradient') {
        return () => ({ addColorStop() { } });
      }
      return () => { };
    },
    set(t, k, v) { t[k] = v; return true; }
  });
}

function boot() {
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
    'src/game/renderer.js'
  ];
  const ctxVm = vm.createContext(sb);
  for (const rel of order) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctxVm, { filename: rel });
  }
  return { MG: sb.MG };
}

function renderRankWith(canvasW, canvasH) {
  const { MG } = boot();
  const rec = [];
  const ctx = makeCtx(rec);
  const shared = { width: canvasW, height: canvasH };
  const game = {
    ctx: ctx, view: { W: 750, H: 1334 }, time: 0,
    platform: {
      name: 'wechat', storage: { get: () => 0, set: () => { } },
      getSharedCanvas: () => shared,
      postOpenData: () => { }, createOffscreen: null
    },
    frameButtons: [],
    bestWin: 10, prizeBallsTotal: 3, giftCardsTotal: 0, dailyBest: 0,
    totalLaunches: 5, totalWins: 2, bestStreak: 1, rankTab: 'best_win',
    demoMode: false, ageBadge: null, ageBadgeLoading: false, ageBadgeFailed: false,
    _rankW: 0, _rankH: 0, _rankBox: null,
    theme: 'min', collection: null,
    themeLabel: () => '极简',
    _onCloseSubmenu: () => { }, _onRankTabBest: () => { },
    _onRankTabPrizes: () => { }, _onRankTabDaily: () => { }
  };
  MG.ui.renderRank(game);
  return { rec, box: game._rankBox };
}

function blitCall(rec, sharedW, sharedH) {
  for (const a of rec) {
    if (a.length === 9 && a[0] && a[0].width === sharedW && a[0].height === sharedH) return a;
  }
  return null;
}

const BOX_W = 600, BOX_H = 520;   /* boxW = cw-60, boxH = ch-300 (H=1334 → ch=820) */

/* A. 真机现场 */
{
  const { rec } = renderRankWith(402, 874);
  const c = blitCall(rec, 402, 874);
  ok(!!c, 'A: 应有 9 参数 drawImage,实际 drawImage 参数长度=' + rec.map(a => a.length).join('/'));
  if (c) {
    const k = Math.min(402 / BOX_W, 874 / BOX_H);
    const expSw = Math.round(BOX_W * k), expSh = Math.round(BOX_H * k);
    ok(c[3] === expSw && c[4] === expSh,
      'A: 采样应为 ' + expSw + '×' + expSh + ',实际 ' + c[3] + '×' + c[4]);
    ok(c[7] === BOX_W && c[8] === BOX_H,
      'A: 目标应为 ' + BOX_W + '×' + BOX_H + ',实际 ' + c[7] + '×' + c[8]);
    console.log('  A 画布 402×874 → 采样 ' + c[3] + '×' + c[4] + ' 贴满 ' + BOX_W + '×' + BOX_H + ' ✓');
  }
}

/* B. 尺寸刚好 */
{
  const { rec } = renderRankWith(600, 520);
  const c = blitCall(rec, 600, 520);
  ok(!!c, 'B: 应有 9 参数 drawImage');
  if (c) {
    ok(c[3] === 600 && c[4] === 520, 'B: 采样应 600×520,实际 ' + c[3] + '×' + c[4]);
    console.log('  B 画布 600×520 → 采样 600×520 ✓');
  }
}

/* C. 只有宽度更大:k 由高度决定,采样不能超宽 */
{
  const { rec } = renderRankWith(900, 520);
  const c = blitCall(rec, 900, 520);
  ok(!!c, 'C: 应有 9 参数 drawImage');
  if (c) {
    const k = Math.min(900 / BOX_W, 520 / BOX_H);   /* = 1 */
    ok(c[3] === Math.round(BOX_W * k), 'C: 采样宽应为 ' + Math.round(BOX_W * k) + ',实际 ' + c[3]);
    ok(c[3] <= 900, 'C: 采样不能超出画布宽');
    console.log('  C 画布 900×520 → 采样 ' + c[3] + '×' + c[4] + '(不失真) ✓');
  }
}

/* D. 两个方向都更小 */
{
  const { rec } = renderRankWith(300, 260);
  const c = blitCall(rec, 300, 260);
  ok(!!c, 'D: 应有 9 参数 drawImage');
  if (c) {
    const k = Math.min(300 / BOX_W, 260 / BOX_H);   /* = 0.5 */
    ok(c[3] === 300 && c[4] === 260,
      'D: 采样应等于画布 300×260,实际 ' + c[3] + '×' + c[4]);
    console.log('  D 画布 300×260 → 采样 300×260(k=' + k + ') ✓');
  }
}

if (fails.length) {
  console.error('\n✗ 贴图采样测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('\n✓ 贴图采样测试全部通过');
