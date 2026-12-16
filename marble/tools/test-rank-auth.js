/* 好友榜拉取策略回归测试
 *
 * 背景(真机截图确认):wx.authorize 申请 scope.WxFriendInteraction 时
 * 既不弹窗也不产生权限记录,设置页也没有对应开关 —— 这个 scope 在
 * 当前环境下申请不到。曾经按"没授权就不拉"处理,结果把本来能用的
 * 好友榜整个挡掉了(玩家只看到"还没开启好友授权",点「去开启」跳到一个
 * 空白的设置页)。
 *
 * 现在的策略:授权最多只是"顺带试一次",绝不能挡住数据拉取。
 *
 *   A. 已授权:拉数据,不弹窗
 *   B. 从没问过:试一次授权,同意后照常拉
 *   C. 之前拒过:不弹窗,但**仍然要拉数据**
 *   D. 授权弹窗失败/接口不存在:仍然要拉数据(核心回归点)
 *   E. 拉取报错时,开放数据域要画"加载失败"而不是"暂无好友成绩"
 *   F. 同一页面反复打开不重复弹授权
 *
 * 用法: node tools/test-rank-auth.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const DIR = require('./test-target').DIR;
const OD_SRC = fs.readFileSync(path.join(ROOT, 'src', 'open-data', 'index.js'), 'utf8');

function makeCtx(sink) {
  return new Proxy({}, {
    get(t, k) {
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() { } });
      if (k === 'canvas') return { width: 750, height: 1334 };
      if (k === 'fillText') return (txt, x, y) => { if (sink) sink.push(String(txt)); };
      return () => { };
    },
    set(t, k, v) { t[k] = v; return true; }
  });
}

function makeCanvas(w, h, sink) {
  const c = { width: w, height: h, style: {} };
  c.getContext = () => makeCtx(sink);
  c.requestAnimationFrame = () => 0;
  c.addEventListener = () => { };
  c.removeEventListener = () => { };
  c.toTempFilePathSync = () => '';
  return c;
}

/* opts.authSetting: undefined = 从没问过, true/false = 已有决定
 * opts.authorizeOk:    弹窗里同意还是拒绝
 * opts.noAuthorize:    完全不提供 wx.authorize(模拟不支持的环境) */
function boot(opts) {
  opts = opts || {};
  const posted = [];
  const authCalls = [];
  const drawn = [];
  let first = true;
  const sandbox = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() } };
  const authSetting = {};
  if (opts.authSetting !== undefined) authSetting['scope.WxFriendInteraction'] = opts.authSetting;

  sandbox.wx = {
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 2, statusBarHeight: 20 }),
    getMenuButtonBoundingClientRect: () => ({ top: 48, bottom: 80, height: 32, width: 87, left: 281, right: 368 }),
    createCanvas: () => { if (first) { first = false; return makeCanvas(2, 2, drawn); } return makeCanvas(256, 256, drawn); },
    createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64 }),
    getStorageSync: () => '',
    setStorageSync: () => { },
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
    getOpenDataContext: () => ({ canvas: makeCanvas(600, 520, drawn), postMessage(m) { posted.push(m); } }),
    getLaunchOptionsSync: () => ({ scene: 1001 }),
    shareAppMessage: () => { },
    getSetting: o => { o.success && o.success({ authSetting: authSetting }); }
  };
  if (!opts.noAuthorize) {
    sandbox.wx.authorize = o => {
      authCalls.push(o.scope);
      if (opts.authorizeOk === false) { o.fail && o.fail({ errMsg: 'authorize:fail' }); return; }
      authSetting['scope.WxFriendInteraction'] = true;
      o.success && o.success();
    };
  }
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
  return { g: sandbox.MG.__game, posted, authCalls, drawn };
}

const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };
const showRanks = posted => posted.filter(m => m.type === 'showRank');

/* ---- A. 已授权:拉数据,不弹窗 ---- */
{
  const h = boot({ authSetting: true });
  h.g.openRank();
  ok(h.authCalls.length === 0, 'A: 已授权不应弹窗(实际 ' + h.authCalls.length + ' 次)');
  ok(showRanks(h.posted).length === 1, 'A: 应拉取榜单');
  console.log('  A 已授权: 直接拉取,不弹窗 ✓');
}

/* ---- B. 从没问过:试一次,同意后照常拉 ---- */
{
  const h = boot({});
  h.g.openRank();
  ok(h.authCalls.length === 1, 'B: 首次应试一次授权(实际 ' + h.authCalls.length + ' 次)');
  ok(showRanks(h.posted).length === 1, 'B: 同意后应拉取榜单');
  console.log('  B 首次: 试一次授权,照常拉取 ✓');
}

/* ---- C. 之前拒过:不弹窗,但仍要拉数据(旧版本在这里挡死了) ---- */
{
  const h = boot({ authSetting: false });
  h.g.openRank();
  ok(h.authCalls.length === 0, 'C: 之前拒过不应再弹窗(实际 ' + h.authCalls.length + ' 次)');
  ok(showRanks(h.posted).length === 1,
    'C: 拒绝过授权也必须拉取榜单(否则好友榜永远空)');
  console.log('  C 已拒绝: 不弹窗,仍然拉取 ✓');
}

/* ---- D. 授权接口失败 / 根本不存在:仍然要拉数据(核心回归点) ---- */
{
  const h = boot({ authorizeOk: false });
  h.g.openRank();
  ok(showRanks(h.posted).length === 1, 'D: 授权失败也必须拉取榜单');
  console.log('  D 授权失败: 仍然拉取 ✓');
}
{
  const h = boot({ noAuthorize: true });
  h.g.openRank();
  ok(showRanks(h.posted).length === 1, 'D: 环境没有 wx.authorize 时也必须拉取榜单');
  console.log('  D 无授权接口: 仍然拉取 ✓');
}

/* ---- E. 拉取报错时开放数据域要画"加载失败" ---- */
{
  const sink = [];
  const canvas = makeCanvas(600, 520, sink);
  let onMsg = null;
  const sb = { console, Math };
  sb.wx = {
    getSharedCanvas: () => canvas,
    createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64 }),
    onMessage: fn => { onMsg = fn; },
    getFriendCloudStorage: o => { o.fail && o.fail({ errMsg: 'getFriendCloudStorage:fail' }); }
  };
  sb.GameGlobal = sb; sb.globalThis = sb;
  vm.runInContext(OD_SRC, vm.createContext(sb), { filename: 'openDataContext/index.js' });
  onMsg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  const joined = sink.join('|');
  ok(joined.indexOf('加载失败') >= 0,
    'E: 拉取报错应显示"加载失败",实际绘制 = ' + joined);
  ok(joined.indexOf('暂无好友成绩') < 0,
    'E: 报错时不能显示"暂无好友成绩"(会被误认为没人玩)');
  console.log('  E 拉取报错: 显示加载失败而非空态 ✓');
}

/* ---- E2. 真的没数据时才显示空态 ---- */
{
  const sink = [];
  const canvas = makeCanvas(600, 520, sink);
  let onMsg = null;
  const sb = { console, Math };
  sb.wx = {
    getSharedCanvas: () => canvas,
    createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64 }),
    onMessage: fn => { onMsg = fn; },
    getFriendCloudStorage: o => { o.success && o.success({ data: [] }); }
  };
  sb.GameGlobal = sb; sb.globalThis = sb;
  vm.runInContext(OD_SRC, vm.createContext(sb), { filename: 'openDataContext/index.js' });
  onMsg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  const joined = sink.join('|');
  ok(joined.indexOf('暂无好友成绩') >= 0, 'E2: 真没数据时应显示空态,实际 = ' + joined);
  ok(joined.indexOf('加载失败') < 0, 'E2: 没数据不应报错');
  console.log('  E2 真的没数据: 显示空态 ✓');
}

/* ---- F. 同一页面反复打开不重复弹授权 ---- */
{
  const h = boot({});
  h.g.openRank();
  h.g.closeSubmenu();
  h.g.openRank();
  h.g.closeSubmenu();
  h.g.openRank();
  ok(h.authCalls.length === 1,
    'F: 同一次启动只应试一次授权(实际 ' + h.authCalls.length + ' 次)');
  ok(showRanks(h.posted).length === 3, 'F: 每次打开都应重新拉取');
  console.log('  F 反复打开: 只问一次授权,每次都拉取 ✓');
}

if (fails.length) {
  console.error('\n✗ 好友榜拉取策略测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('\n✓ 好友榜拉取策略测试全部通过');
