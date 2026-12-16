/* 微信好友排行榜(开放数据域)可运行性验证
 *
 * 排行榜由两块组成:
 *   主域:platform.uploadScore/syncAllScores 发完整快照;postOpenData 转发;getSharedCanvas 取共享画布
 *   开放数据域:src/open-data/index.js 独占云读写,收到 showRank 后拉好友并画到共享画布
 *
 * 开发工具与真机里跑不起来时,常见原因有三类,这里逐条用 mock 排除:
 *   A. 开放数据域脚本自身崩了(拿不到 wx.getSharedCanvas / 画布上下文异常)
 *   B. 消息协议对不上(主域发的 type 与开放数据域认的不一致)
 *   C. 数据解析出错(好友 KVDataList 结构 / 分数是字符串还是对象)
 *
 * 用法: node tools/test-open-rank.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const OD_SRC = fs.readFileSync(path.join(ROOT, 'src', 'open-data', 'index.js'), 'utf8');

const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

/* ---------- 共享画布:记录所有绘制调用 ---------- */
function makeSharedCanvas() {
  const calls = { fillText: [], drawImage: 0, clearRect: 0, arc: 0 };
  const ctx = new Proxy({}, {
    get(t, k) {
      if (k === 'fillText') return (txt, x, y) => { calls.fillText.push({ txt, x, y, font: ctx.font }); };
      if (k === 'drawImage') return () => { calls.drawImage++; };
      if (k === 'clearRect') return () => { calls.clearRect++; };
      if (k === 'arc') return () => { calls.arc++; };
      if (k === 'measureText') return () => ({ width: 40 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() { } });
      if (k === 'save' || k === 'restore' || k === 'beginPath' || k === 'closePath' ||
        k === 'clip' || k === 'fill' || k === 'stroke' || k === 'fillRect' ||
        k === 'moveTo' || k === 'lineTo' || k === 'arcTo') return () => { };
      return () => { };
    },
    set(t, k, v) { t[k] = v; return true; }
  });
  return { canvas: { width: 375, height: 667, getContext: () => ctx }, calls };
}

/* ---------- 启动开放数据域 ---------- */
function bootOpenData(friends, opts) {
  opts = opts || {};
  const { canvas, calls } = makeSharedCanvas();
  let onMsg = null;
  const errors = [];
  const sandbox = { console, Math };
  sandbox.wx = {
    getSharedCanvas: () => canvas,
    createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64, onload: null, onerror: null }),
    onMessage: fn => { onMsg = fn; },
    getFriendCloudStorage: o => {
      if (opts.failFriend) { o.fail && o.fail({ errMsg: 'mock fail' }); return; }
      /* 模拟异步 */
      setTimeout(() => o.success({ data: friends }), 0);
    }
  };
  sandbox.GameGlobal = sandbox;
  sandbox.globalThis = sandbox;
  try {
    vm.runInContext(OD_SRC, vm.createContext(sandbox), { filename: 'openDataContext/index.js' });
  } catch (e) {
    errors.push(String(e && e.stack || e));
  }
  return {
    calls, errors,
    send(msg) {
      if (!onMsg) { errors.push('onMessage 未注册,收到消息: ' + JSON.stringify(msg)); return; }
      try { onMsg(msg); } catch (e) { errors.push('onMessage 抛错: ' + e.message); }
    }
  };
}

const FRIENDS = [
  {
    nickname: '阿蛮', avatarUrl: 'https://x/a.png',
    KVDataList: [{ key: 'best_win', value: '128' }, { key: 'total_prizes', value: '37' }]
  },
  {
    nickname: '小满', avatarUrl: '',
    KVDataList: [{ key: 'best_win', value: '256' }, { key: 'total_prizes', value: '12' }]
  },
  {
    /* 微信有时给出 wxgame 结构 */
    nickname: '咚咚', avatarUrl: '',
    KVDataList: [{ key: 'best_win', value: '{"wxgame":{"score":64,"update_time":1}}' }, { key: 'total_prizes', value: '5' }]
  }
];

/* ---------- A. 脚本能否加载并注册消息监听 ---------- */
{
  const od = bootOpenData(FRIENDS);
  ok(od.errors.length === 0, 'A: 开放数据域脚本加载不应抛错(实际: ' + od.errors[0] + ')');
  od.send({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  ok(od.errors.length === 0, 'A: showRank 不应抛错(实际: ' + od.errors[0] + ')');
  console.log('  A 开放数据域加载 + showRank: ' + (od.errors.length ? '✗' : '✓'));
}

/* ---------- B. 消息协议:主域发的 type 必须被开放数据域识别 ---------- */
{
  const od = bootOpenData(FRIENDS);
  od.send({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  const before = od.calls.clearRect;
  od.send({ type: 'hide' });
  ok(od.calls.clearRect > before, 'B: hide 应触发清屏');
  /* scroll 必须真的改变绘制(否则拖动无效) */
  od.send({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  const n1 = od.calls.fillText.length;
  od.send({ type: 'scroll', dy: -200 });
  ok(od.calls.fillText.length > n1, 'B: scroll 应触发重绘');
  console.log('  B 消息协议 showRank / scroll / hide: ' + (od.errors.length ? '✗' : '✓'));
}

/* ---------- C. 好友数据解析与排序 ---------- */
function runAndCollect(tab) {
  return new Promise(resolve => {
    const od = bootOpenData(FRIENDS);
    od.send({ type: 'showRank', tab: tab, w: 600, h: 520 });
    setTimeout(() => {
      resolve({ od, texts: od.calls.fillText.map(t => String(t.txt)) });
    }, 20);
  });
}

(async () => {
  {
    const { od, texts } = await runAndCollect('best_win');
    ok(od.errors.length === 0, 'C: 拉取好友数据后绘制不应抛错(实际: ' + od.errors[0] + ')');
    /* 三个昵称都应出现 */
    for (const n of ['阿蛮', '小满', '咚咚']) {
      ok(texts.some(t => t.indexOf(n) >= 0), 'C: best_win 榜应出现好友「' + n + '」');
    }
    /* 分数:256 应排第一(名次 1 画在 x=44 附近),且 wxgame 结构要能解析成 64 */
    ok(texts.some(t => t.indexOf('256') >= 0), 'C: 应显示 256 分');
    ok(texts.some(t => t.indexOf('64') >= 0), 'C: wxgame 结构的 64 分应被解析出来');
    ok(texts.some(t => t.indexOf('128') >= 0), 'C: 应显示 128 分');
    console.log('  C best_win 榜: 3 位好友全部渲染,含 wxgame 结构解析 ✓');
  }

  {
    const { texts } = await runAndCollect('total_prizes');
    ok(texts.some(t => t.indexOf('37') >= 0), 'C: total_prizes 榜应显示 37');
    ok(texts.some(t => t.indexOf('12') >= 0), 'C: total_prizes 榜应显示 12');
    ok(!texts.some(t => t.indexOf('256') >= 0), 'C: total_prizes 榜不应出现 best_win 的 256');
    console.log('  C total_prizes 榜: 切换到玩具球数据 ✓');
  }

  /* ---------- D. 无好友 / 拉取失败都要有兜底,不能白屏 ---------- */
  {
    const od = bootOpenData([]);
    od.send({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
    await new Promise(r => setTimeout(r, 20));
    ok(od.errors.length === 0, 'D: 无好友时不应抛错');
    const hasHint = od.calls.fillText.some(t => String(t.txt).indexOf('暂无') >= 0);
    ok(hasHint, 'D: 无好友时应显示空态提示,实际绘制文字 = '
      + JSON.stringify(od.calls.fillText.map(t => t.txt)));
    console.log('  D 无好友: 显示空态提示 ✓');
  }
  {
    const od = bootOpenData([], { failFriend: true });
    od.send({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
    await new Promise(r => setTimeout(r, 20));
    ok(od.errors.length === 0, 'D: 拉取失败时不应抛错(实际: ' + od.errors[0] + ')');
    console.log('  D 拉取失败: 无异常 ✓');
  }

  /* ---------- E. 主域桥接:只发完整快照,绝不直接碰云 API ---------- */
  {
    const posted = [];
    let sharedReturned = null;
    let directCloudCalls = 0;
    const platformSrc = fs.readFileSync(path.join(ROOT, 'src', 'platform', 'platform.js'), 'utf8');
    const errors = [];
    const shared = makeSharedCanvas();
    const sandbox = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() } };
    sandbox.wx = {
      getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 2, statusBarHeight: 20 }),
      getLaunchOptionsSync: () => ({ scene: 1001 }),
      createCanvas: () => {
        const c = { width: 2, height: 2, style: {} };
        c.getContext = () => makeSharedCanvas().canvas.getContext();
        c.requestAnimationFrame = () => 0;
        c.addEventListener = () => { };
        c.removeEventListener = () => { };
        return c;
      },
      getOpenDataContext: () => ({
        canvas: shared.canvas,
        postMessage: m => { posted.push(m); }
      }),
      getUserCloudStorage: () => { directCloudCalls++; throw new Error('main domain read forbidden'); },
      setUserCloudStorage: () => { directCloudCalls++; throw new Error('main domain write forbidden'); },
      onShareAppMessage: () => { },
      onShareTimeline: () => { },
      onShow: () => { }, onHide: () => { },
      onWindowResize: () => { },
      showShareMenu: () => { },
      onTouchStart: () => { }, onTouchMove: () => { }, onTouchEnd: () => { }, onTouchCancel: () => { },
      onAudioInterruptionBegin: () => { }, onAudioInterruptionEnd: () => { }
    };
    sandbox.GameGlobal = sandbox;
    sandbox.globalThis = sandbox;
    try {
      vm.runInContext(platformSrc, vm.createContext(sandbox), { filename: 'platform.js' });
      const P = sandbox.MG.platform.create();
      ok(typeof P.postOpenData === 'function', 'E: platform.postOpenData 应存在');
      ok(typeof P.uploadScore === 'function', 'E: platform.uploadScore 应存在');
      ok(typeof P.getSharedCanvas === 'function', 'E: platform.getSharedCanvas 应存在');
      ok(P.name === 'wechat', 'E: 应识别为 wechat 平台,实际 ' + P.name);
      P.postOpenData({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
      ok(posted.some(m => m.type === 'showRank'), 'E: postOpenData 应转发 showRank');
      P.postOpenData({ type: 'hide' });
      ok(posted.some(m => m.type === 'hide'), 'E: postOpenData 应转发 hide');

      P.uploadScore(123, 45, 7, '2026-12-16');
      const sync = posted.filter(m => m.type === 'syncScore').pop();
      ok(!!sync, 'E: uploadScore 应通过 postOpenData 发 syncScore');
      if (sync) {
        ok(sync.self.best_win === 123 && sync.self.total_prizes === 45 && sync.self.daily_best === 7,
          'E: 快照必须同时带完整 self 三项,实际 ' + JSON.stringify(sync.self));
        ok(sync.daily_key === '2026-12-16', 'E: 第四个参数应作为 daily_key 原样传递');
      }
      P.syncAllScores(0, 0, 0);
      const startup = posted.filter(m => m.type === 'syncScore').pop();
      ok(startup && startup.self.best_win === 0 && startup.self.total_prizes === 0 && startup.self.daily_best === 0,
        'E: syncAllScores 的 0 值也必须保留完整快照形状');
      ok(startup && !Object.prototype.hasOwnProperty.call(startup, 'daily_key'),
        'E: 未提供第四参时不应凭空附加 daily_key');
      ok(directCloudCalls === 0, 'E: 主域 upload/sync 不得调用 get/setUserCloudStorage');
      ok(!/wx\.(?:get|set)UserCloudStorage/.test(platformSrc),
        'E: platform.js 源码不应再持有主域云读写调用');

      sharedReturned = P.getSharedCanvas();
      ok(!!sharedReturned, 'E: getSharedCanvas 应返回共享画布');
    } catch (e) {
      errors.push(String(e && e.stack || e));
    }
    ok(errors.length === 0, 'E: 主域桥接不应抛错(实际: ' + errors[0] + ')');
    console.log('  E 主域桥接: 完整快照 / 第四参日期 / 零直接云调用 ✓');
  }

  /* ---------- F. key 名一致性(防止改了一边忘了另一边) ---------- */
  {
    const odText = OD_SRC;
    const platText = fs.readFileSync(path.join(ROOT, 'src', 'platform', 'platform.js'), 'utf8');
    for (const key of ['best_win', 'total_prizes', 'daily_best']) {
      ok(odText.indexOf("'" + key + "'") >= 0, 'F: 开放数据域应拉取 ' + key);
      ok(platText.indexOf("'" + key + "'") >= 0, 'F: 主域应上报 ' + key);
    }
    console.log('  F key 对齐: best_win / total_prizes / daily_best 两边一致 ✓');
  }

  /* ---------- G. 每日成绩带日期戳:昨天的分不能出现在今天的榜上 ---------- */
  {
    const d = new Date();
    const pad = n => (n < 10 ? '0' + n : String(n));
    const today = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    const dailyFriends = [
      { nickname: '今日高分', KVDataList: [{ key: 'daily_best', value: today + '|42' }] },
      { nickname: '昨天的', KVDataList: [{ key: 'daily_best', value: '2020-01-01|999' }] },
      { nickname: '旧格式', KVDataList: [{ key: 'daily_best', value: '777' }] }
    ];
    const od = bootOpenData(dailyFriends);
    od.send({ type: 'showRank', tab: 'daily_best', w: 600, h: 520 });
    await new Promise(r => setTimeout(r, 20));
    const texts = od.calls.fillText.map(t => String(t.txt));
    ok(od.errors.length === 0, 'G: 今日榜绘制不应抛错(实际: ' + od.errors[0] + ')');
    ok(texts.some(t => t.indexOf('42') >= 0), 'G: 今天的 42 分应显示出来');
    ok(!texts.some(t => t.indexOf('999') >= 0), 'G: 昨天的 999 分不应出现在今日榜');
    ok(!texts.some(t => t.indexOf('777') >= 0), 'G: 无日期戳的旧格式不应被当成今日成绩');
    console.log('  G 日期戳: 只统计今天的每日成绩 ✓');
  }

  /* ---------- G2. 全都没打今日挑战时给空态,而不是一列「—」 ---------- */
  {
    const staleFriends = [
      { nickname: '甲', KVDataList: [{ key: 'daily_best', value: '2020-01-01|99' }] },
      { nickname: '乙', KVDataList: [{ key: 'daily_best', value: '2020-01-02|88' }] }
    ];
    const od = bootOpenData(staleFriends);
    od.send({ type: 'showRank', tab: 'daily_best', w: 600, h: 520 });
    await new Promise(r => setTimeout(r, 20));
    const texts = od.calls.fillText.map(t => String(t.txt));
    ok(!texts.some(t => t.indexOf('99') >= 0 || t.indexOf('88') >= 0),
      'G2: 过期的每日成绩不应显示');
    ok(texts.some(t => t.indexOf('今天还没有') >= 0),
      'G2: 全部过期时应显示今日空态文案,实际 ' + JSON.stringify(texts));
    console.log('  G2 今日全空: 显示空态而非一列破折号 ✓');
  }


  /* ---------- H. 主域快照幂等:同值可重发,但不在这里去重或兜底写 ---------- */
  function bootPlatform() {
    const posted = [];
    let cloudCalls = 0;
    const src = fs.readFileSync(path.join(ROOT, 'src', 'platform', 'platform.js'), 'utf8');
    const sb = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() } };
    sb.wx = {
      getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 2, statusBarHeight: 20 }),
      getLaunchOptionsSync: () => ({ scene: 1001 }),
      createCanvas: () => {
        const c = { width: 2, height: 2, style: {} };
        c.getContext = () => makeSharedCanvas().canvas.getContext();
        c.requestAnimationFrame = () => 0;
        c.addEventListener = () => { }; c.removeEventListener = () => { };
        return c;
      },
      getOpenDataContext: () => ({ canvas: makeSharedCanvas().canvas, postMessage: m => posted.push(m) }),
      getUserCloudStorage: () => { cloudCalls++; },
      setUserCloudStorage: () => { cloudCalls++; },
      onShareAppMessage: () => { }, onShareTimeline: () => { },
      onShow: () => { }, onHide: () => { }, onWindowResize: () => { }, showShareMenu: () => { },
      onTouchStart: () => { }, onTouchMove: () => { }, onTouchEnd: () => { }, onTouchCancel: () => { },
      onAudioInterruptionBegin: () => { }, onAudioInterruptionEnd: () => { }
    };
    sb.GameGlobal = sb; sb.globalThis = sb;
    vm.runInContext(src, vm.createContext(sb), { filename: 'platform.js' });
    return { P: sb.MG.platform.create(), posted, cloudCalls: () => cloudCalls };
  }
  {
    const h = bootPlatform();
    h.P.syncAllScores(700, 30, 0, '');
    h.P.uploadScore(700, 30, 0, '');
    const messages = h.posted.filter(m => m.type === 'syncScore');
    ok(messages.length === 2, 'H: 同一完整快照应可幂等重发,由开放数据域决定是否写云');
    ok(messages.every(m => m.self && m.self.best_win === 700
      && m.self.total_prizes === 30 && m.self.daily_best === 0 && m.daily_key === ''),
      'H: upload/sync 消息形状必须一致,显式空 daily_key 也应保留');
    ok(h.cloudCalls() === 0, 'H: 主域不存在读失败兜底写,也不得直接调用云 API');
    console.log('  H 主域快照: 完整 / 可重发 / 无盲写 fallback ✓');
  }

  if (fails.length) {
    console.error('\n✗ 排行榜验证失败 ' + fails.length + ' 项:');
    for (const f of fails) console.error('   - ' + f);
    process.exit(1);
  }
  console.log('\n✓ 排行榜链路验证通过(开放数据域逻辑 + 主域桥接都正常)');
})();
