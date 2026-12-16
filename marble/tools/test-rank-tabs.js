/* 好友排行榜三个 tab 的渲染冒烟
 *
 * 开放数据域的排序/空态由 test-open-rank.js 覆盖,这里测的是主域这一侧:
 * 点 tab 会不会真的把 showRank 带去正确的 tab 名、三个 tab 都画得出来、
 * 非法 tab 会不会把状态搞坏。
 *
 * 用法: node tools/test-rank-tabs.js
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
      if (k === 'canvas') return { width: 750, height: 1334 };
      return () => { };
    },
    set(t, k, v) { t[k] = v; return true; }
  });
}

/* 主画布的绘制上下文要记录 fillText,用来检查三个 tab 的几何关系。
 * 只记录文字和坐标,不关心像素。 */
const drawn = [];
function makeRecordingCtx() {
  const base = makeCtx();
  return new Proxy(base, {
    get(t, k) {
      if (k === 'fillText') {
        return (txt, x, y) => { drawn.push({ txt: String(txt), x: Number(x), y: Number(y) }); };
      }
      return Reflect.get(t, k);
    },
    set(t, k, v) { t[k] = v; return true; }
  });
}

function makeCanvas(w, h) {
  const c = { width: w, height: h, style: {} };
  c.getContext = () => makeRecordingCtx();
  c.requestAnimationFrame = () => 0;
  c.addEventListener = () => { };
  c.removeEventListener = () => { };
  c.toTempFilePathSync = () => '';
  return c;
}

const storage = {};
const posted = [];
const uploads = [];
let first = true;

const sandbox = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() } };
sandbox.wx = {
  getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 2, statusBarHeight: 20 }),
  getMenuButtonBoundingClientRect: () => ({ top: 48, bottom: 80, height: 32, width: 87, left: 281, right: 368 }),
  createCanvas: () => { if (first) { first = false; return makeCanvas(2, 2); } return makeCanvas(256, 256); },
  createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64 }),
  getStorageSync: k => (storage[k] !== undefined ? storage[k] : ''),
  setStorageSync: (k, v) => { storage[k] = v; },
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
  setUserCloudStorage: o => { uploads.push(o); },
  getUserCloudStorage: o => { o.success && o.success({ KVDataList: [] }); },
  /* 授权:默认已授权,openRank 才会去拉数据 */
  getSetting: o => { o.success && o.success({ authSetting: { 'scope.WxFriendInteraction': true } }); },
  authorize: o => { o.success && o.success(); },
  openSetting: o => { o.success && o.success({ authSetting: { 'scope.WxFriendInteraction': true } }); },
  getOpenDataContext: () => ({ canvas: makeCanvas(600, 520), postMessage(m) { posted.push(m); } }),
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

const g = sandbox.MG.__game;
if (!g) { console.error('✗ 游戏未启动'); process.exit(1); }

const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

g.openRank();
ok(g.state === 'rank', 'openRank 后应进入 rank 状态,实际 ' + g.state);
ok(posted.some(m => m.type === 'showRank' && m.tab === 'best_win'),
  '进入排行应默认请求 best_win');

for (const tab of ['total_prizes', 'daily_best', 'best_win']) {
  try {
    g.setRankTab(tab);
    g.render();
  } catch (e) {
    fails.push('渲染 ' + tab + ' 抛错: ' + (e && e.message));
  }
  ok(g.rankTab === tab, '切到 ' + tab + ' 后 rankTab 应为 ' + tab + ',实际 ' + g.rankTab);
  ok(posted.some(m => m.type === 'showRank' && m.tab === tab && m.tabOnly === true),
    '切到 ' + tab + ' 应发 showRank(tab=' + tab + ', tabOnly=true),不重新拉好友');
}

/* 非法 tab 必须回退,不能把 _rankBox / 渲染搞坏 */
try { g.setRankTab('bogus'); g.render(); } catch (e) {
  fails.push('非法 tab 渲染抛错: ' + (e && e.message));
}
ok(g.rankTab === 'best_win', '非法 tab 应回退到 best_win,实际 ' + g.rankTab);

/* 关闭时要发 hide,否则共享画布会留在主菜单上 */
g.closeSubmenu();
ok(posted.some(m => m.type === 'hide'), '关闭排行应发 hide');

/* 三个 tab 的几何:必须按顺序排开、互不重叠、且都在卡片内。
 * 卡片宽 660 —— 塞进第三块 tab 时最容易出的问题就是挤出边框或压在一起,
 * 而这类问题只看代码里的数字是看不出来的,必须量渲染时的真实坐标。 */
{
  drawn.length = 0;
  g.openRank();          /* 上面 closeSubmenu 已经把状态退回 menu,这里要重新进排行 */
  g.setRankTab('best_win');
  g.render();
  const tabNames = ['单次最高', '玩具球榜', '今日挑战'];
  for (const nm of tabNames) {
    const hit = drawn.filter(d => d.txt === nm);
    ok(hit.length === 1, '三 tab 布局: 应恰好画一次「' + nm + '」(实际 ' + hit.length + ' 次)');
  }
  const xs = tabNames.map(nm => {
    const d = drawn.find(x => x.txt === nm);
    return d ? d.x : null;
  });
  ok(xs.every(v => v != null), '三 tab 布局: 三块标签都应被绘制');
  if (xs.every(v => v != null)) {
    ok(xs[0] < xs[1] && xs[1] < xs[2],
      '三 tab 布局: 应自左向右排列,实际 x = ' + JSON.stringify(xs));
    /* 标签是居中对齐,间距至少要有 168(一个 tab 宽)才不会视觉粘连 */
    ok(xs[1] - xs[0] >= 160 && xs[2] - xs[1] >= 160,
      '三 tab 布局: 相邻 tab 中心距应 >= 160,实际 ' + (xs[1] - xs[0]) + ' / ' + (xs[2] - xs[1]));
    /* 卡片 cx=45 宽 660 → 右边界 705;最右 tab 的文字中心加上半宽不能越界 */
    ok(xs[2] + 84 <= 705, '三 tab 布局: 最右 tab 不应越出卡片右边缘(x=' + xs[2] + ')');
    ok(xs[0] - 84 >= 45, '三 tab 布局: 最左 tab 不应越出卡片左边缘(x=' + xs[0] + ')');
  }
  const ys = tabNames.map(nm => { const d = drawn.find(x => x.txt === nm); return d ? d.y : null; });
  ok(ys.every(v => v != null && Math.abs(v - ys[0]) < 1), '三 tab 布局: 三块应在同一行');
  console.log('  三 tab 实际坐标 x = ' + JSON.stringify(xs) + '  y = ' + JSON.stringify(ys) + ' ✓');
}

if (fails.length) {
  console.error('\n✗ 排行 tab 冒烟失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('✓ 排行三 tab: 切换转发 / 渲染 / 非法值回退 / 关闭 hide 全部正常');
