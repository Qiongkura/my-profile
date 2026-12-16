/* 好友数据拉取节流测试
 *
 * 真机日志:`getFriendCloudStorage:fail meet frequency limit, please slow down`
 * —— 微信对这个接口有频率限制。之前每次 showRank 都无条件拉一次,
 * 而主域在「打开榜单」和「切 tab」时都会发 showRank,来回切几下就撞上限流。
 *
 *   A. 首次打开:拉一次
 *   B. 5 秒内再次打开:不拉,用缓存
 *   C. 切 tab(tabOnly):不拉,只重画
 *   D. 超过 5 秒:允许重新拉
 *   E. 失败后 8 秒内不重试(避免限流时越试越糟)
 *
 * 用法: node tools/test-rank-throttle.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const OD_SRC = fs.readFileSync(path.join(ROOT, 'src', 'open-data', 'index.js'), 'utf8');
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

function makeCtx(sink) {
  return new Proxy({}, {
    get(t, k) {
      if (k === 'measureText') return () => ({ width: 100 });
      if (k === 'fillText') return txt => { if (sink) sink.push(String(txt)); };
      if (k === 'clearRect') return () => { if (sink) sink.draws = (sink.draws || 0) + 1; };
      return () => { };
    },
    set(t, k, v) { t[k] = v; return true; }
  });
}

function boot(opts) {
  opts = opts || {};
  let now = 1000000;
  let calls = 0;
  let fail = !!opts.fail;
  const drawn = [];
  const canvas = { width: 600, height: 520, getContext: () => makeCtx(drawn) };
  let onMsg = null;
  const RealDate = Date;
  function FakeDate(a, b, c, d, e, f, g) {
    if (!(this instanceof FakeDate)) return new RealDate(now).toString();
    return arguments.length ? new RealDate(a, b, c, d, e, f, g) : new RealDate(now);
  }
  FakeDate.now = () => now;
  FakeDate.parse = RealDate.parse;
  FakeDate.UTC = RealDate.UTC;
  FakeDate.prototype = RealDate.prototype;
  const sb = { console, Math, Date: FakeDate };
  let pending = null;
  sb.wx = {
    getSharedCanvas: () => canvas,
    createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64 }),
    onMessage: fn => { onMsg = fn; },
    getFriendCloudStorage: o => {
      calls++;
      if (opts.throwFriend) throw new Error('friend threw');
      if (opts.manualFriend) { pending = o; return; }
      if (fail) { o.fail && o.fail({ errMsg: 'meet frequency limit' }); return; }
      const data = opts.empty ? [] : [{
        nickname: 'A',
        KVDataList: [{ key: 'best_win', value: '10' }, { key: 'total_prizes', value: '3' }]
      }];
      o.success && o.success({ data });
    }
  };
  sb.GameGlobal = sb;
  sb.globalThis = sb;
  vm.runInContext(OD_SRC, vm.createContext(sb), { filename: 'open-data/index.js' });
  return {
    msg: m => onMsg(m),
    calls: () => calls,
    drawn,
    setFail: value => { fail = !!value; },
    advance: ms => { now += ms; },
    resolveFriends(data) {
      const o = pending; pending = null;
      if (o) o.success && o.success({ data: data || [] });
    }
  };
}

/* A. 首次打开拉一次 */
{
  const h = boot();
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  ok(h.calls() === 1, 'A: 首次打开应拉 1 次,实际 ' + h.calls());
  console.log('  A 首次打开: 拉 1 次 ✓');
}

/* B. 5 秒内不重复拉 */
{
  const h = boot();
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  h.advance(1000);
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  h.advance(1000);
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  ok(h.calls() === 1, 'B: 5 秒内重复打开不应再拉(实际 ' + h.calls() + ' 次)');
  console.log('  B 5 秒内重复打开: 仍只拉 1 次 ✓');
}

/* C. 切 tab 不拉 */
{
  const h = boot();
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  ok(h.calls() === 1, 'C 前置: 首次应拉 1 次');
  h.advance(20000);   /* 即使超过节流窗口 */
  h.msg({ type: 'showRank', tab: 'total_prizes', tabOnly: true, w: 600, h: 520 });
  h.msg({ type: 'showRank', tab: 'daily_best', tabOnly: true, w: 600, h: 520 });
  h.msg({ type: 'showRank', tab: 'best_win', tabOnly: true, w: 600, h: 520 });
  ok(h.calls() === 1,
    'C: 切 tab 不应重新拉数据(实际 ' + h.calls() + ' 次)—— 否则来回切就撞限流');
  console.log('  C 切 tab: 不重新拉,只重画 ✓');
}

/* D. 超过 5 秒可以重新拉 */
{
  const h = boot();
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  h.advance(6000);
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  ok(h.calls() === 2, 'D: 超过 5 秒应允许重拉(实际 ' + h.calls() + ' 次)');
  console.log('  D 超过 5 秒: 允许重拉 ✓');
}

/* E. 失败后冷却更久 */
{
  const h = boot({ fail: true });
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  ok(h.calls() === 1, 'E 前置: 首次应拉 1 次');
  h.advance(6000);   /* 超过成功的 5 秒窗口,但没到失败的 8 秒 */
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  ok(h.calls() === 1,
    'E: 失败后 8 秒内不应重试(实际 ' + h.calls() + ' 次)—— 限流时越试越糟');
  h.advance(3000);   /* 累计 9 秒 */
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  ok(h.calls() === 2, 'E: 超过 8 秒后应重试(实际 ' + h.calls() + ' 次)');
  console.log('  E 失败后冷却 8 秒,之后可重试 ✓');
}

/* F. 失败后切完全部 tab:只重画,self 行与真实错误都保留 */
{
  const h = boot({ fail: true });
  const self = { best_win: 12, total_prizes: 34, daily_best: 56 };
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520, self });
  const cases = [
    ['best_win', '+12'],
    ['total_prizes', '34 球'],
    ['daily_best', '+56']
  ];
  for (const [tab, score] of cases) {
    h.drawn.length = 0; h.drawn.draws = 0;
    h.msg({ type: 'showRank', tab, tabOnly: true, w: 600, h: 520 }); /* 故意不再带 self */
    ok(h.calls() === 1, 'F: 失败后 ' + tab + ' tabOnly 不得再拉好友');
    ok(h.drawn.draws === 1, 'F: ' + tab + ' 应立即重画一次,实际 ' + h.drawn.draws);
    ok(h.drawn.includes('我'), 'F: 消息未带 self 时 ' + tab + ' 仍应保留自己的行');
    ok(h.drawn.some(t => t.indexOf(score) >= 0), 'F: ' + tab + ' 应显示自己的 ' + score);
    ok(h.drawn.some(t => t.indexOf('meet frequency limit') >= 0),
      'F: ' + tab + ' 仍应显示真实好友错误');
  }
  h.drawn.length = 0;
  h.advance(1000);
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 }); /* 冷却期普通打开也不带 self */
  ok(h.calls() === 1, 'F: 失败冷却期普通打开不应额外请求');
  ok(h.drawn.includes('我') && h.drawn.some(t => t.indexOf('+12') >= 0),
    'F: 普通消息不带 self 也不能清掉旧兜底');
  console.log('  F 失败后所有 tab: self / 真实错误保留且零额外好友请求 ✓');
}

/* G. 第二次拉取失败不得清掉上一次成功的好友与 self 兜底 */
{
  const h = boot();
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  h.advance(9000);
  h.setFail(true);
  h.drawn.length = 0;
  h.msg({
    type: 'showRank', tab: 'best_win', w: 600, h: 520,
    self: { best_win: 7, total_prizes: 6, daily_best: 5 }
  });
  ok(h.calls() === 2, 'G 前置: 超过成功窗口应进行第二次拉取');
  ok(h.drawn.includes('A') && h.drawn.includes('我'), 'G: 失败后应同时保留好友 A 与自己');
  ok(h.drawn.some(t => t.indexOf('+10') >= 0) && h.drawn.some(t => t.indexOf('+7') >= 0),
    'G: 好友旧分与 self 新分都应保留');
  ok(h.drawn.some(t => t.indexOf('meet frequency limit') >= 0), 'G: 失败仍应透传真实错误');
  h.drawn.length = 0;
  h.msg({ type: 'showRank', tab: 'total_prizes', tabOnly: true, w: 600, h: 520 });
  ok(h.calls() === 2, 'G: 失败后切 tab 不得再请求');
  ok(h.drawn.includes('A') && h.drawn.includes('我'), 'G: 切 tab 后旧好友与 self 仍在');
  ok(h.drawn.some(t => t.indexOf('3 球') >= 0) && h.drawn.some(t => t.indexOf('6 球') >= 0),
    'G: total_prizes 缓存应按 tab 正确重建');
  console.log('  G 二次失败: 旧 rawFriends + self fallback + errMsg 全部保留 ✓');
}

/* H. 空好友成功态同样严格 redraw-only */
{
  const h = boot({ empty: true });
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  for (const tab of ['best_win', 'total_prizes', 'daily_best']) {
    h.drawn.length = 0; h.drawn.draws = 0;
    h.msg({ type: 'showRank', tab, tabOnly: true, w: 600, h: 520 });
    ok(h.calls() === 1, 'H: 空好友时 ' + tab + ' tabOnly 不得补发请求');
    ok(h.drawn.draws === 1, 'H: 空好友时 ' + tab + ' 仍应立即重画');
  }
  console.log('  H 空好友所有 tab: 立即重画且零额外请求 ✓');
}

/* I. 在途好友请求不并发,慢回包后冷却仍按原请求时间计算 */
{
  const h = boot({ manualFriend: true });
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  ok(h.calls() === 1, 'I 前置: 首次应拉 1 次');
  h.advance(6000);
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  ok(h.calls() === 1, 'I1: 首个请求未回包时不得并发第二发,实际 ' + h.calls());
  h.resolveFriends([{ nickname: 'A', KVDataList: [{ key: 'best_win', value: '42' }] }]);
  ok(h.calls() === 1, 'I2: 回包本身不得触发额外请求');
  h.advance(6000);
  h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });
  ok(h.calls() === 2, 'I3: 回包后超过冷却窗口才允许重新拉取,实际 ' + h.calls());
  console.log('  I 在途请求: 不并发/不乱序 ✓');
}

/* J. getFriendCloudStorage 同步抛错也要转成错误态,不能冒泡中断消息处理 */
{
  const h = boot({ throwFriend: true });
  let threw = null;
  try { h.msg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 }); }
  catch (e) { threw = e; }
  ok(!threw, 'J1: 好友接口同步抛错不应冒泡,实际=' + (threw && threw.message));
  ok(h.drawn.some(t => t.indexOf('friend threw') >= 0),
    'J2: 应显示真实抛错信息,实际=' + JSON.stringify(h.drawn));
  console.log('  J 同步抛错: 捕获并显示真实错误 ✓');
}

if (fails.length) {
  console.error('\n✗ 拉取节流测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('\n✓ 拉取节流测试全部通过');
