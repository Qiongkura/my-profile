/* 小游戏构建冒烟测试:在 Node 里伪造最小可用的小游戏全局环境,
 * 加载 dist/wx(或 dist/douyin)的产物,验证启动 → 菜单 → 图鉴装扮/解锁主题
 * → 排行榜 → 对局 → 发射 → 连中/图鉴抽取 → 生命周期挂起恢复 → 4套主题
 * → 暂停/结算/续命 全流程不抛异常。
 *
 * 运行: node tools/smoke-minigame.js [dist目录]
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const DIR = process.argv[2] || path.join(__dirname, '..', 'dist', 'wx');
const IS_DOUYIN = path.basename(DIR) === 'douyin';

/* --- 伪造最小可用的小游戏全局环境 --- */
let drawCalls = 0;
function makeCanvas(w, h) {
  const cvs = {
    width: w || 750,
    height: h || 1334,
    getContext() { return makeCtx(cvs); },
    requestAnimationFrame() { return 0; },
    addEventListener() {},
    removeEventListener() {},
    toTempFilePathSync() { return 'wxfile://tmp_share_card.jpg'; },
    style: {}
  };
  return cvs;
}
function makeCtx(cvs) {
  return new Proxy({}, {
    get(t, k) {
      if (k === 'canvas') return cvs;
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (k === 'createPattern') return () => ({});
      if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return () => { drawCalls++; };
    },
    set() { return true; }
  });
}
const mainCanvas = makeCanvas(750, 1334);
const sharedCanvas = makeCanvas(600, 520);
const storage = {};
let firstCanvas = true;

function makeSysApi(isDy) {
  const api = {
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 2, statusBarHeight: 20 }),
    getMenuButtonBoundingClientRect: () => ({ top: 48, bottom: 80, height: 32, width: 87, left: 281, right: 368 }),
    createCanvas: () => {
      if (firstCanvas) { firstCanvas = false; return mainCanvas; }
      return makeCanvas(256, 256);
    },
    createImage: () => ({ set src(v) {}, get src() { return ''; }, onload: null, onerror: null, width: 64, height: 64 }),
    getStorageSync: k => (storage[k] !== undefined ? storage[k] : ''),
    setStorageSync: (k, v) => { storage[k] = v; },
    onTouchStart: cb => { sandbox.__touchDown = cb; },
    onTouchMove: cb => { sandbox.__touchMove = cb; },
    onTouchEnd: cb => { sandbox.__touchUp = cb; },
    onTouchCancel: () => {},
    onHide: cb => { sandbox.__onHide = cb; },
    onShow: cb => { sandbox.__onShow = cb; },
    onAudioInterruptionBegin: cb => { sandbox.__onAudioIntBegin = cb; },
    onAudioInterruptionEnd: cb => { sandbox.__onAudioIntEnd = cb; },
    onWindowResize: () => {},
    getUpdateManager: () => ({ onUpdateReady() {}, applyUpdate() {} }),
    showModal: () => {},
    showShareMenu: () => {},
    onShareAppMessage: cb => { sandbox.__shareMsgCb = cb; },
    onShareTimeline: cb => { sandbox.__shareTimelineCb = cb; },
    createInnerAudioContext: () => ({
      play() {}, pause() {}, stop() {}, destroy() {},
      onError() {}, onEnded() {}, onCanplay() {},
      src: '', loop: false, volume: 1, paused: true
    }),
    loadSubpackage: opts => { if (opts && opts.success) opts.success(); return { onProgress() {}, then() {} }; },
    vibrateShort() {},
    shareAppMessage() {},
    setPreferredFramesPerSecond() {},
    navigateToScene() {},
    getLaunchOptionsSync: () => (isDy ? { launch_from: 'homepage', location: 'sidebar_card' } : { scene: 1001 })
  };
  if (!isDy) {
    api.setUserCloudStorage = () => {};
    api.getOpenDataContext = () => ({ canvas: sharedCanvas, postMessage() {} });
    api.createRewardedVideoAd = () => ({
      onClose() {}, onError() {},
      show: () => Promise.resolve(),
      load: () => Promise.resolve()
    });
  }
  return api;
}

const sandbox = {
  console,
  setTimeout, clearTimeout, setInterval, clearInterval,
  performance: { now: () => Date.now() }
};
if (IS_DOUYIN) sandbox.tt = makeSysApi(true);
else sandbox.wx = makeSysApi(false);

sandbox.GameGlobal = sandbox;
sandbox.globalThis = sandbox;
sandbox.window = undefined;
const c = vm.createContext(sandbox);

const loaded = {};
sandbox.require = function (rel) {
  const abs = path.resolve(DIR, rel);
  if (loaded[abs]) return;
  loaded[abs] = true;
  if (!fs.existsSync(abs)) throw new Error('require 找不到文件: ' + rel);
  vm.runInContext(fs.readFileSync(abs, 'utf8'), c, { filename: abs });
};
const entry = path.join(DIR, 'game.js');
vm.runInContext(fs.readFileSync(entry, 'utf8'), c, { filename: entry });

const g = sandbox.MG && sandbox.MG.__game;
if (!g) { console.error('✗ 游戏未启动'); process.exit(1); }
console.log('✓ 启动成功 (' + (IS_DOUYIN ? 'douyin' : 'wechat') + '), 画布', g.view.W + 'x' + g.view.H);

/* 1. 菜单 + 图鉴 + 排行榜渲染 */
for (let i = 0; i < 3; i++) g.frame(0.016);
g._onOpenCollection();
g.frame(0.016);
const drawRes = sandbox.MG.collection.drawPrize();
g.equipCollectible(drawRes.item.id);
g.giftCardsTotal = 6;
g.unlockOrSwitchTheme('neon');
g.frame(0.016);
g.unlockOrSwitchTheme('mint');
g.frame(0.016);
g.closeSubmenu();
g.openRank();
g.setRankTab('total_prizes');
g.frame(0.016);
g.closeSubmenu();
console.log('✓ 菜单 / 图鉴装扮 / 主题解锁 / 排行榜渲染通过');

/* 2. 开局 + 每日/复访补给 + 发射 + 物理推进 */
g.startGame();
for (let i = 0; i < 10; i++) g.frame(0.016);
console.log('✓ 进入对局, 弹珠库 =', g.bank, '| 钉子 =', g.board.pegs.length);

g.launch(0.8);
for (let i = 0; i < 120; i++) g.frame(0.016);
console.log('✓ 发射推进 120 帧, 场上弹珠 =', g.world.balls.length);

/* 3. 模拟连中 + 生命周期切后台/回前台 + 4 套主题 */
const litHole = g.board.holes.find(h => h.lit);
if (litHole) {
  const b1 = new sandbox.MG.entities.Marble(litHole.cx, g.board.floorY - 20, 0, 100, 0);
  g.captureHole(b1);
  const litHole2 = g.board.holes.find(h => h.lit);
  if (litHole2) {
    const b2 = new sandbox.MG.entities.Marble(litHole2.cx, g.board.floorY - 20, 0, 100, 1);
    g.captureHole(b2);
  }
}
for (const th of ['min', 'arcade', 'neon', 'mint']) {
  g.setTheme(th);
  g.frame(0.016);
}
if (sandbox.__onHide) sandbox.__onHide();
if (sandbox.__onShow) sandbox.__onShow(IS_DOUYIN ? { launch_from: 'homepage', location: 'sidebar_card' } : {});
if (sandbox.__shareMsgCb) sandbox.__shareMsgCb();
console.log('✓ 连中(' + g.streak + ') / 四主题切换 / 前后台恢复 / 被动分享回调通过');

/* 4. 暂停 / 结算 / 续命 */
g._onPause(); g.frame(0.016);
g._onResume(); g.frame(0.016);
g.endRound(); g.frame(0.016);
g.reviveRound(); g.frame(0.016);
if (g.state !== 'play') { console.error('✗ 续命后未恢复 play 状态'); process.exit(1); }
console.log('✓ 暂停 / 结算 / 续命全流程通过 (drawCalls=' + drawCalls + ')');

if ((g.errors || []).length) {
  console.error('✗ 运行错误:', g.errors);
  process.exit(1);
}
console.log('\n全部通过, 零异常');
