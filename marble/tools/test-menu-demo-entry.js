/* 菜单演示入口布局回归测试
 *
 * 用户反馈过的问题:「为什么演示按键放在风格切换上呢」—— 旧实现把演示模式做成
 * 浮在「机台风格」按钮右侧 78px 的方块,占掉了风格按钮的点击区域。
 *
 * 本测试锁死以下不变式,防止以后又把调试入口塞回主按钮区:
 *   1. 演示入口热区与菜单里任何其他按钮都不重叠(含按钮自身的内缩区域)
 *   2. 演示入口热区完全在按钮块「机台风格」下缘之下(垂直不相交)
 *   3. 演示入口热区不压装饰球带(装饰球最高点之下才算安全)
 *   4. 演示入口热区在统计行之上(不压统计文字)
 *   5. 多个屏高下都成立
 *
 * 用法: node tools/test-menu-demo-entry.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DIR = require('./test-target').DIR;

function makeCtx() {
  return new Proxy({}, {
    get(t, k) {
      if (k === 'measureText') return (s) => ({ width: String(s).length * 9 });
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

/* 以指定逻辑屏高启动(750 宽固定)
 * 注意:platform.applySize() 有短路——画布尺寸恰好等于 css* dpr 时直接 return,
 * cssW/cssH 保持默认 667,view.H 就永远算成 1334。所以这里必须让画布尺寸
 * 与实际系统尺寸「不匹配」,才能驱动真实的尺寸计算路径。 */
function boot(H) {
  const mainCanvas = makeCanvas(2, 2);          /* 故意不匹配,强制 applySize 走完整流程 */
  let first = true;
  const storage = {};
  const sandbox = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() } };
  sandbox.wx = {
    getSystemInfoSync: () => {
      /* view.H = 750 * cssH / cssW 夹在 [1200,1560],反解出等价的 css 尺寸 */
      const cssW = 375, cssH = cssW * H / 750;
      return { windowWidth: cssW, windowHeight: cssH, pixelRatio: 2, statusBarHeight: 20 };
    },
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

const HEIGHTS = [1200, 1334, 1440, 1560];

for (const H of HEIGHTS) {
  const { g } = boot(H);
  g.state = 'menu';
  g.frameButtons.length = 0;
  g.render();                                  /* 渲染一帧,采集本帧所有按钮热区 */

  const btns = g.frameButtons.slice();
  ok(btns.length > 0, 'H=' + H + ': 菜单应至少注册 1 个按钮(实际 ' + btns.length + ')');

  /* 演示入口是最后注册的那个(frameButtons 逆序遍历命中,后注册优先级高) */
  const demo = btns[btns.length - 1];
  const others = btns.slice(0, -1);

  ok(!!demo && demo.cb === g._onDemo,
    'H=' + H + ': 最后一个注册的热区应是演示入口(实际 cb ' + (demo && demo.cb && demo.cb.name) + ')');

  if (!demo || demo.cb !== g._onDemo) continue;

  /* 1. 与任何其他按钮都不重叠 —— 这是用户反馈的原始问题 */
  for (let i = 0; i < others.length; i++) {
    ok(!overlap(demo, others[i]),
      'H=' + H + ': 演示入口热区与第 ' + i + ' 个按钮重叠 '
      + '(demo ' + JSON.stringify(demo) + ' vs ' + JSON.stringify(others[i]) + ')');
  }

  /* 2. 完全在「机台风格」按钮下缘之下 */
  const themeBtn = others[others.length - 1];
  ok(demo.y >= themeBtn.y + themeBtn.h,
    'H=' + H + ': 演示入口应在「机台风格」按钮下缘之下(链接 y=' + demo.y
    + ', 风格按钮底=' + (themeBtn.y + themeBtn.h) + ')');

  /* 3. 不压装饰球带
   * 用实测几何反推布局,而不是把 ui.js 的常量再抄一遍:
   *   机台风格按钮在 by0+256 处注册 → by0 = themeBtn.y - 256
   *   装饰球带 = [by0 + blockH + 18, statsY - 54],blockH 由链接自身位置得出
   *   原本只用 bandH>=50 时才画球,球最低/最高点按 bob∈[0,1] 取极值。 */
  const backH = 323, panelH = 250;
  const bottom = H - panelH;
  const statsY = bottom - 166;
  const by0 = themeBtn.y - 256;
  const bandBot = statsY - 54;
  const bandTop = demo.y + demo.h + 18;        /* 链接热区底 = by0+blockH,再 +18 */
  const bandH = bandBot - bandTop;
  const viewH = g.view.H;

  ok(Math.abs(viewH - H) < 1,
    'H=' + H + ': view.H 应为 ' + H + '(实际 ' + viewH + '),否则本测试没测到目标屏高');

  if (bandH >= 50) {
    /* 球心最高 = bandBot - min(110, bandH*0.62);球半径最大 13+2*4=21 */
    const highestCenter = bandBot - Math.min(110, bandH * 0.62);
    const highestTop = highestCenter - 21;
    ok(demo.y + demo.h <= highestTop,
      'H=' + H + ': 演示入口压到装饰球(链接底=' + (demo.y + demo.h).toFixed(0)
      + ', 最高球顶=' + highestTop.toFixed(0) + ')');
  }

  /* 4. 在统计行上方,不压统计文字(统计基线 statsY,字号 21 → 上缘约 statsY-11) */
  ok(demo.y + demo.h <= statsY - 11,
    'H=' + H + ': 演示入口压到统计行(链接底=' + (demo.y + demo.h).toFixed(0)
    + ', 统计上缘≈' + (statsY - 11).toFixed(0) + ')');

  console.log('  H=' + H + '  view.H=' + viewH
    + '  风格按钮底=' + (themeBtn.y + themeBtn.h).toFixed(0)
    + '  链接=' + demo.y.toFixed(0) + '..' + (demo.y + demo.h).toFixed(0)
    + '  隙=' + (demo.y - themeBtn.y - themeBtn.h).toFixed(0)
    + '  装饰带高=' + (bandH > 0 ? bandH.toFixed(0) : '无')
    + '  按钮数=' + btns.length);
}

/* ---------- 额外:开关行为 ---------- */
{
  const { g } = boot(1334);
  g.state = 'menu';
  ok(g.demoMode === false || g.demoMode === undefined, '初始应关闭演示模式');
  g.toggleDemo();
  ok(g.demoMode === true, 'toggleDemo 后应开启');
  g.toggleDemo();
  ok(g.demoMode === false, '再次 toggleDemo 后应关闭');
}

if (fails.length) {
  console.error('✗ 菜单演示入口布局测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('✓ 菜单演示入口布局测试全部通过');
console.log('  1 不与任何按钮重叠 / 2 在风格按钮之下 / 3 不压装饰球 / 4 不压统计行 / 5 四档屏高均成立');
