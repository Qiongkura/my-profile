/* 主菜单按钮布局回归测试(含新增的每日挑战)
 *
 * 背景:主菜单的可视高度是 H - backH - panelH,而 H 被钳在 [1200,1560]。
 * H=1200 时(768×1024 的 iPad 就会落到这里)按钮块几乎顶满,
 * 所以任何"再加一行"的改动都可能把间距压到负数。
 *
 * 这条测试不关心具体像素,只锁死三条几何不变式:
 *   1. 所有注册的热区两两不重叠(重叠 = 点一个触发另一个)
 *   2. 每个热区都在「顶栏下缘」与「统计行上缘」之间,不压标题也不压统计
 *   3. 相邻按钮之间的垂直缝隙 >= 6px(视觉上不至于粘成一块)
 *
 * 用法: node tools/test-menu-layout.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DIR = require('./test-target').DIR;

function makeCtx() {
  return new Proxy({}, {
    get(t, k) {
      if (k === 'measureText') return () => ({ width: 60 });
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

function boot(H, theme) {
  const mainCanvas = makeCanvas(2, 2);
  let first = true;
  const storage = theme ? { mm_theme: theme } : {};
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
  return { g, sandbox, storage };
}

const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };
const overlap = (a, b) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const label = b => {
  if (b.cb === undefined || b.cb === null) return '(无回调)';
  if (b.cb === Game0.game._onStartGame) return '开始游戏';
  if (b.cb === Game0.game._onStartDaily) return '每日挑战';
  if (b.cb === Game0.game._onOpenHelp) return '玩法说明';
  if (b.cb === Game0.game._onOpenCollection) return '图鉴';
  if (b.cb === Game0.game._onOpenRank) return '排行';
  if (b.cb === Game0.game._onToggleTheme) return '机台风格';
  if (b.cb === Game0.game._onDemo) return '演示链接';
  return '?';
};
const Game0 = { game: null };

const HEIGHTS = [1200, 1334, 1440, 1560];
const THEMES = [null, 'arcade'];
const MARGIN = 6;

for (const theme of THEMES) {
  for (const H of HEIGHTS) {
    const tag = 'H=' + H + (theme ? ' [' + theme + ']' : '');
    const { g, sandbox } = boot(H, theme);
    Game0.game = g;
    const layout = sandbox.MG.config.layout;
    g.state = 'menu';
    g.frameButtons.length = 0;
    g.render();

    const btns = g.frameButtons.slice();
    const top = layout.backH;
    const statsY = (H - layout.panelH) - 166;

    /* 只看主内容区里的按钮(顶部图标簇的圆钮在 y≈42,属于另一层,单独放行) */
    const main = btns.filter(b => b.y > top);

    ok(main.length >= 7,
      tag + ': 主内容区按钮数应 >= 7(开始/每日/说明/图鉴/排行/风格/演示),实际 ' + main.length
      + ' → ' + main.map(label).join(','));

    /* 1. 两两不重叠 */
    for (let i = 0; i < main.length; i++) {
      for (let j = i + 1; j < main.length; j++) {
        ok(!overlap(main[i], main[j]),
          tag + ': 「' + label(main[i]) + '」与「' + label(main[j]) + '」热区重叠');
      }
    }

    /* 2. 竖向范围:在顶栏下缘之后、统计文字之上 */
    for (const b of main) {
      ok(b.y >= top,
        tag + ': 「' + label(b) + '」顶部 ' + b.y.toFixed(1) + ' 压到顶栏(下缘 ' + top + ')');
      /* 统计文字是单行,中线在 statsY;留半行高(约 18px) */
      ok(b.y + b.h <= statsY - 18,
        tag + ': 「' + label(b) + '」底部 ' + (b.y + b.h).toFixed(1)
        + ' 压到统计行(中线 ' + statsY.toFixed(1) + ')');
    }

    /* 3. 竖向按 y 排序后,相邻缝隙 >= MARGIN
     *    (只对"同一列且横向有交叠"的按钮要求,左右并排的按钮不算) */
    const sorted = main.slice().sort((a, b) => a.y - b.y);
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1], b = sorted[i];
      const sameCol = a.x < b.x + b.w && b.x < a.x + a.w;
      if (!sameCol) continue;
      const gap = b.y - (a.y + a.h);
      ok(gap >= MARGIN,
        tag + ': 「' + label(a) + '」与「' + label(b) + '」竖向缝隙仅 ' + gap.toFixed(1) + 'px(要求 >= ' + MARGIN + ')');
    }

    /* 4. 每日挑战入口必须存在且可点 */
    const daily = main.find(b => b.cb === g._onStartDaily);
    ok(!!daily, tag + ': 找不到每日挑战入口热区');
    if (daily) {
      ok(daily.w >= 180, tag + ': 每日挑战按钮过窄(' + daily.w + ')');
      ok(daily.h >= 40, tag + ': 每日挑战按钮过矮(' + daily.h + ')');
    }

    /* 5. 主按钮「开始游戏」仍是视觉上最靠上、最大的那个 */
    const start = main.find(b => b.cb === g._onStartGame);
    ok(!!start, tag + ': 找不到开始游戏');
    if (start) {
      ok(start.w >= daily.w, tag + ': 开始游戏应不窄于每日挑战');
      ok(start.h >= daily.h, tag + ': 开始游戏应不矮于每日挑战');
    }
  }
}

if (fails.length) {
  console.error('✗ 主菜单布局测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('✓ 主菜单布局测试通过(4 种屏高 × 2 种主题)');
console.log('  不重叠 / 不压顶栏与统计 / 相邻缝隙 >= ' + MARGIN + 'px / 每日挑战入口存在');
