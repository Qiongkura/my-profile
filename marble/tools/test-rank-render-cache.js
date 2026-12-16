/* 开放数据域渲染缓存与头像调度测试
 * 用法: node tools/test-rank-render-cache.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const OD_SRC = fs.readFileSync(path.join(ROOT, 'src', 'open-data', 'index.js'), 'utf8');
const failures = [];
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failures.push(name + ': ' + (e && e.message || e)); console.log('  ✗ ' + name); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function equal(actual, expected, msg) {
  assert(actual === expected, msg + ' (实际 ' + actual + ', 期望 ' + expected + ')');
}

function boot(friends) {
  let onMsg = null;
  let now = 1000000;
  const RealDate = Date;
  function FakeDate(a, b, c, d, e, f, g) {
    if (!(this instanceof FakeDate)) return new RealDate(now).toString();
    return arguments.length ? new RealDate(a, b, c, d, e, f, g) : new RealDate(now);
  }
  FakeDate.now = () => now;
  FakeDate.parse = RealDate.parse;
  FakeDate.UTC = RealDate.UTC;
  FakeDate.prototype = RealDate.prototype;
  let friendCalls = 0;
  let friendFail = false;
  let timerId = 0;
  const timers = [];
  const images = [];
  const texts = [];
  const stats = { draws: 0, drawImages: 0 };
  const canvas = { width: 600, height: 520 };
  const ctx = new Proxy({}, {
    get(t, k) {
      if (k === 'clearRect') return () => { stats.draws++; };
      if (k === 'drawImage') return () => { stats.drawImages++; };
      if (k === 'fillText') return txt => { texts.push(String(txt)); };
      if (k === 'measureText') return () => ({ width: 10 });
      return () => { };
    },
    set(t, k, v) { t[k] = v; return true; }
  });
  canvas.getContext = () => ctx;
  const sb = {
    console, Math,
    Date: FakeDate,
    setTimeout: (fn, delay) => {
      timers.push({ id: ++timerId, fn, delay, ran: false });
      return timerId;
    },
    clearTimeout: () => { }
  };
  sb.wx = {
    getSharedCanvas: () => canvas,
    onMessage: fn => { onMsg = fn; },
    createImage: () => {
      const img = {
        onload: null, onerror: null, width: 64, height: 64,
        _src: '',
        set src(value) { this._src = value; },
        get src() { return this._src; }
      };
      images.push(img);
      return img;
    },
    getFriendCloudStorage: o => {
      friendCalls++;
      if (friendFail) o.fail && o.fail({ errMsg: 'render mock failure' });
      else o.success && o.success({ data: friends });
    }
  };
  sb.GameGlobal = sb;
  sb.globalThis = sb;
  vm.runInContext(OD_SRC, vm.createContext(sb), { filename: 'src/open-data/index.js' });
  return {
    images, texts, stats, timers,
    send: msg => onMsg(msg),
    calls: () => friendCalls,
    advance: ms => { now += ms; },
    setNow: ms => { now = ms; },
    setFriendFail: value => { friendFail = !!value; },
    pendingTimers: () => timers.filter(t => !t.ran).length,
    flushAvatars: () => {
      const pending = timers.filter(t => !t.ran);
      pending.forEach(t => { t.ran = true; t.fn(); });
    }
  };
}

function friend(name, score, avatarUrl) {
  return {
    nickname: name, avatarUrl: avatarUrl || '',
    KVDataList: [
      { key: 'best_win', value: String(score) },
      { key: 'total_prizes', value: String(score + 1) },
      { key: 'daily_best', value: '2020-01-01|' + score }
    ]
  };
}

test('解析/排序行缓存仅在 friends/self/tab 变化时失效', () => {
  let parses = 0;
  const friends = [12, 30, 20].map((score, i) => {
    const f = friend('F' + i, score);
    const kv = f.KVDataList;
    Object.defineProperty(f, 'KVDataList', { get: () => { parses++; return kv; } });
    return f;
  });
  const h = boot(friends);
  h.send({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  equal(parses, 3, '好友成功后应解析一次三行');

  h.send({ type: 'scroll', dy: 20 });
  h.send({ type: 'resize', w: 600, h: 460 });
  h.send({ type: 'hide' });
  h.send({ type: 'showRank', tab: 'best_win', w: 600, h: 460 });
  equal(h.calls(), 1, '冷却期重开不应重拉好友');
  equal(parses, 3, 'scroll/resize/hide/冷却重开都必须复用行缓存');

  h.send({ type: 'showRank', tab: 'best_win', tabOnly: true, w: 600, h: 460,
    self: { best_win: 8, total_prizes: 9, daily_best: 0 } });
  equal(parses, 6, '新 self 才使缓存失效');
  h.send({ type: 'scroll', dy: 0 });
  equal(parses, 6, 'self 后的滚动仍复用缓存');

  h.send({ type: 'showRank', tab: 'total_prizes', tabOnly: true, w: 600, h: 460 });
  equal(parses, 9, '切 tab 应按新 key 重建');
  h.send({ type: 'showRank', tab: 'best_win', tabOnly: true, w: 600, h: 460 });
  equal(parses, 12, '切回 tab 也是明确失效点');
  h.send({ type: 'showRank', tab: 'best_win', tabOnly: true, w: 600, h: 460 });
  equal(parses, 12, '同 tab 且未带 self 不应失效');

  h.advance(6000);
  h.send({ type: 'showRank', tab: 'best_win', w: 600, h: 460 });
  equal(h.calls(), 2, '超过窗口应重新拉好友');
  equal(parses, 15, '好友成功更新必须使缓存失效');
  h.advance(9000);
  h.setFriendFail(true);
  h.send({ type: 'showRank', tab: 'best_win', w: 600, h: 460 });
  equal(h.calls(), 3, '失败请求应实际发生');
  equal(parses, 15, '失败只改错误态,不得清空或重建旧好友行');
  assert(h.texts.includes('F0') && h.texts.includes('我'), '失败绘制仍应有旧好友与 self');
});

test('头像只加载可见行,onload 合帧而消息仍立即绘制', () => {
  const friends = [];
  for (let i = 0; i < 12; i++) friends.push(friend('A' + i, 100 - i, 'https://img/' + i + '.png'));
  const h = boot(friends);
  h.send({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  equal(h.images.length, 6, '600×520 只应加载六个可见/部分可见头像');
  equal(h.images.map(i => i.src).join(','), [0, 1, 2, 3, 4, 5].map(i => 'https://img/' + i + '.png').join(','),
    '只能加载排序后可见头像,不得预取屏外行');

  const before = h.stats.draws;
  h.images[0].onload();
  h.images[1].onload();
  h.images[2].onload();
  h.images[3].onload();
  equal(h.stats.draws, before, 'onload 本身不应同步连画四次');
  equal(h.pendingTimers(), 1, '同批 onload 只能排一个绘制定时器');

  h.send({ type: 'scroll', dy: 0 });
  equal(h.stats.draws, before + 1, '消息绘制必须保持立即执行');
  equal(h.stats.drawImages, 4, '立即消息帧应使用四张已 ready 的可见头像');
  equal(h.pendingTimers(), 1, '立即消息不应取消/复制头像批次');
  h.flushAvatars();
  equal(h.stats.draws, before + 2, '批处理结束只追加一帧');
  equal(h.stats.drawImages, 8, '合帧只再画一次四张 ready 头像,而非四次');

  h.images[4].onload();
  h.images[5].onload();
  equal(h.pendingTimers(), 1, '下一批也只能排一次');
  h.flushAvatars();
  equal(h.stats.draws, before + 3, '第二批只再追加一帧');

  const loadedBeforeScroll = h.images.length;
  h.send({ type: 'scroll', dy: 1000 });
  equal(h.images.length, 12, '滚到底部后才加载其余六个可见头像');
  assert(loadedBeforeScroll < h.images.length, '滚动测试必须真的触发新头像加载');
});

test('已有 isSelf 行时主域快照覆盖旧分,syncScore 实时刷新自身行', () => {
  const selfFriend = {
    nickname: '旧昵称', isSelf: true,
    KVDataList: [
      { key: 'best_win', value: '10' },
      { key: 'total_prizes', value: '3' },
      { key: 'daily_best', value: '2020-01-01|5' }
    ]
  };
  const h = boot([selfFriend, friend('好友', 50)]);
  h.send({
    type: 'showRank', tab: 'best_win', w: 600, h: 520,
    self: { best_win: 80, total_prizes: 9, daily_best: 0 }
  });
  assert(h.texts.some(t => t.indexOf('+80') >= 0), '主域快照 +80 应覆盖 isSelf 旧行 +10');
  h.texts.length = 0;
  h.send({ type: 'scroll', dy: 0 });
  assert(!h.texts.includes('我'), '已有 isSelf 行时不得再追加一个重复的「我」');
  assert(h.texts.filter(t => t === '旧昵称').length === 1, '原有 isSelf 行应保留且只画一次');

  const friendCalls = h.calls();
  h.texts.length = 0;
  h.send({ type: 'syncScore', self: { best_win: 90, total_prizes: 9, daily_best: 0 } });
  equal(h.calls(), friendCalls, 'syncScore 不应触发好友重新拉取');
  assert(h.texts.some(t => t.indexOf('+90') >= 0), 'syncScore 到达后可见榜单应刷新为 +90');
  assert(!h.texts.some(t => t.indexOf('+80') >= 0), 'syncScore 后不得残留旧分 +80');

  h.texts.length = 0;
  h.send({ type: 'showRank', tab: 'total_prizes', tabOnly: true, w: 600, h: 520 });
  assert(h.texts.some(t => t.indexOf('9 球') >= 0), 'total_prizes 应使用主域权威值 9');
  assert(!h.texts.some(t => t.indexOf('3 球') >= 0), '不得显示好友缓存里的旧值 3');
});

test('跨零点自动失效行缓存,昨日每日成绩不再显示为今日', () => {
  const day1 = new Date(2026, 4, 6, 23, 59, 0).getTime();
  const h = boot([]);
  h.setNow(day1);
  h.send({
    type: 'showRank', tab: 'daily_best', w: 600, h: 520,
    self: { best_win: 0, total_prizes: 0, daily_best: 25 },
    daily_key: '2026-05-06'
  });
  assert(h.texts.some(t => t.indexOf('+25') >= 0), '当天每日快照应显示 +25');

  h.advance(2 * 60 * 1000);
  h.texts.length = 0;
  h.send({ type: 'scroll', dy: 0 });
  assert(!h.texts.some(t => t.indexOf('+25') >= 0), '跨零点后昨日 +25 不得继续当今日成绩');
  assert(h.texts.some(t => t.indexOf('今天还没有好友完成每日挑战') >= 0),
    '跨天后每日榜应回到今日空态');
});

test('无 URL 行不创建头像,resize/scroll 不重复创建已缓存 URL', () => {
  const h = boot([friend('A', 10), friend('B', 9)]);
  h.send({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  equal(h.images.length, 0, '无 avatarUrl 不应创建 Image');
  h.send({ type: 'scroll', dy: 1 });
  h.send({ type: 'resize', w: 600, h: 500 });
  equal(h.images.length, 0, '重画也不应创建空头像');
});

if (failures.length) {
  console.error('\n✗ 渲染缓存/头像调度失败 ' + failures.length + ' 项:');
  for (const failure of failures) console.error('   - ' + failure);
  process.exit(1);
}
console.log('\n✓ 渲染缓存与头像调度 ' + passed + ' 组测试全部通过');
