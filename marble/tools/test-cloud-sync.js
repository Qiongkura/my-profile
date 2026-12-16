/* 开放数据域云成绩协调器回归测试
 * 直接运行 src,手工控制读写回调与定时器,覆盖 max、失败、重试和乱序。
 * 用法: node tools/test-cloud-sync.js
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
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (e) {
    failures.push(name + ': ' + (e && e.message || e));
    console.log('  ✗ ' + name);
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function equal(actual, expected, msg) {
  assert(actual === expected, msg + ' (实际 ' + JSON.stringify(actual) + ', 期望 ' + JSON.stringify(expected) + ')');
}
function cloneKV(list) { return (list || []).map(x => ({ key: x.key, value: String(x.value) })); }
function keyOf(list, key) { return (list || []).find(x => x.key === key); }
function todayKey() {
  const d = new Date();
  const pad = n => n < 10 ? '0' + n : String(n);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
const TODAY = todayKey();

function boot(opts) {
  opts = opts || {};
  let onMsg = null;
  let timerId = 0;
  let friendCalls = 0;
  let remote = cloneKV(opts.remote || []);
  const reads = [];
  const writes = [];
  const timers = [];
  const errors = [];
  const drawn = [];
  const readResults = (opts.readResults || []).slice();
  const writeResults = (opts.writeResults || []).slice();
  const canvas = { width: 600, height: 520 };
  const ctx = new Proxy({}, {
    get(t, k) {
      if (k === 'fillText') return txt => { drawn.push(String(txt)); };
      if (k === 'measureText') return () => ({ width: 10 });
      return () => { };
    },
    set(t, k, v) { t[k] = v; return true; }
  });
  canvas.getContext = () => ctx;

  function respondRead(rec, result) {
    if (!rec || rec.done) return;
    rec.done = true;
    if (result === 'fail') rec.options.fail && rec.options.fail({ errMsg: 'mock read fail' });
    else {
      const kv = Array.isArray(result) ? result : remote;
      rec.options.success && rec.options.success({ KVDataList: cloneKV(kv) });
    }
  }
  function respondWrite(rec, result) {
    if (!rec || rec.done) return;
    rec.done = true;
    if (result === 'fail') rec.options.fail && rec.options.fail({ errMsg: 'mock write fail' });
    else rec.options.success && rec.options.success({});
  }

  const wx = {
    getSharedCanvas: () => canvas,
    createImage: () => ({ set src(v) { }, onload: null, onerror: null }),
    onMessage: fn => { onMsg = fn; },
    getFriendCloudStorage: o => {
      friendCalls++;
      if (opts.friendFail) o.fail && o.fail({ errMsg: 'friend real error' });
      else o.success && o.success({ data: opts.friends || [] });
    }
  };
  if (opts.cloud !== false) {
    wx.getUserCloudStorage = o => {
      const rec = { options: o, done: false };
      reads.push(rec);
      if (opts.throwRead) throw new Error('mock read throw');
      if (opts.manualReads) return;
      respondRead(rec, readResults.length ? readResults.shift() : (opts.readFail ? 'fail' : remote));
    };
    wx.setUserCloudStorage = o => {
      const rec = { options: o, list: cloneKV(o.KVDataList), done: false };
      writes.push(rec);
      if (opts.throwWrite) throw new Error('mock write throw');
      if (opts.manualWrites) return;
      respondWrite(rec, writeResults.length ? writeResults.shift() : (opts.writeFail ? 'fail' : 'success'));
    };
  }
  const sb = {
    console, Math, Date, JSON,
    setTimeout: (fn, delay) => {
      const timer = { id: ++timerId, fn, delay, cleared: false, ran: false };
      timers.push(timer);
      return timer.id;
    },
    clearTimeout: id => {
      const timer = timers.find(t => t.id === id);
      if (timer) timer.cleared = true;
    }
  };
  sb.wx = wx;
  sb.GameGlobal = sb;
  sb.globalThis = sb;
  vm.runInContext(OD_SRC, vm.createContext(sb), { filename: 'src/open-data/index.js' });

  return {
    reads, writes, timers, errors, drawn,
    friendCalls: () => friendCalls,
    send(msg) {
      try { onMsg(msg); } catch (e) { errors.push(String(e && e.stack || e)); }
    },
    read(index, result) { respondRead(reads[index], result); },
    write(index, result) { respondWrite(writes[index], result); },
    setRemote(kv) { remote = cloneKV(kv); },
    runTimers(includeCleared) {
      /* includeCleared=true 故意重放已取消旧定时器,验证版本防线本身。 */
      for (let steps = 0; steps < 50; steps++) {
        const timer = timers.find(t => !t.ran && (includeCleared || !t.cleared));
        if (!timer) return;
        timer.ran = true;
        timer.fn();
      }
      throw new Error('定时器未在 50 步内收敛(可能无限重试)');
    },
    activeTimerCount: () => timers.filter(t => !t.ran && !t.cleared).length
  };
}

function snapshot(best, total, daily) {
  return { best_win: best, total_prizes: total, daily_best: daily };
}

test('云端 800 时本地 0/500 均不回退,只有明确更高项才写', () => {
  const h = boot({ remote: [
    { key: 'best_win', value: '800' },
    { key: 'total_prizes', value: '700' },
    { key: 'daily_best', value: TODAY + '|40' }
  ] });
  h.send({ type: 'syncScore', self: snapshot(0, 0, 0), daily_key: TODAY });
  h.send({ type: 'syncScore', self: snapshot(500, 500, 12), daily_key: TODAY });
  equal(h.writes.length, 0, '低快照不能产生覆盖写');
  h.send({ type: 'syncScore', self: snapshot(900, 0, 50), daily_key: TODAY });
  equal(h.writes.length, 1, '更高 best/daily 应产生一次写');
  equal(h.writes[0].list.length, 2, '不得夹带会降低的 total_prizes');
  equal(keyOf(h.writes[0].list, 'best_win').value, '900', 'best 应写新最大值');
  equal(keyOf(h.writes[0].list, 'daily_best').value, TODAY + '|50', 'daily 应写当天新最大值');
  assert(!keyOf(h.writes[0].list, 'total_prizes'), '本地 total=0 不得覆盖云端 700');
  equal(h.errors.length, 0, '同步不应抛错');
});

test('本地更高时 read-max-write 只 payload 增加项', () => {
  const h = boot({ remote: [
    { key: 'best_win', value: '300' },
    { key: 'total_prizes', value: '400' }
  ] });
  h.send({ type: 'syncScore', self: snapshot(500, 20, 0), daily_key: TODAY });
  equal(h.writes.length, 1, '本地 500 应补报');
  equal(h.writes[0].list.length, 1, '只能包含增加项');
  equal(h.writes[0].list[0].key, 'best_win', '增加项应为 best_win');
  equal(h.writes[0].list[0].value, '500', 'best_win 值应为 500');
});

test('读失败零写,重试重新读且有界指数退避', () => {
  const h = boot({ readFail: true });
  h.send({ type: 'syncScore', self: snapshot(660, 33, 9), daily_key: TODAY });
  equal(h.reads.length, 1, '首次应读一次');
  equal(h.writes.length, 0, '读失败绝不能写');
  h.runTimers(false);
  equal(h.reads.length, 4, '初次 + 三次重试后必须停止');
  equal(h.writes.length, 0, '所有读失败仍必须零写');
  equal(h.timers.filter(t => t.ran).map(t => t.delay).join(','), '500,1000,2000', '退避间隔应有界倍增');
  equal(h.activeTimerCount(), 0, '达到上限后不得再排定时器');
});

test('写失败不推进 confirmed,重试仍写;成功后才去重', () => {
  const h = boot({ writeResults: ['fail', 'success'] });
  h.send({ type: 'syncScore', self: snapshot(12, 0, 0), daily_key: TODAY });
  equal(h.writes.length, 1, '首次写一次');
  equal(h.activeTimerCount(), 1, '写失败应安排重试');
  h.runTimers(false);
  equal(h.reads.length, 2, '写重试前必须重新读');
  equal(h.writes.length, 2, '失败值 12 不能被 confirmed 吞掉');
  equal(keyOf(h.writes[1].list, 'best_win').value, '12', '重试仍应写 12');
  h.send({ type: 'syncScore', self: snapshot(12, 0, 0), daily_key: TODAY });
  equal(h.reads.length, 3, 'show/upload 新快照允许重读');
  equal(h.writes.length, 2, '成功后的同值才由 confirmed 去重');
});

test('旧 12 的已排重试在新 30 到达后失效', () => {
  const h = boot({ readResults: ['fail', []] });
  h.send({ type: 'syncScore', self: snapshot(12, 0, 0) });
  equal(h.activeTimerCount(), 1, '12 读失败应先排重试');
  h.send({ type: 'syncScore', self: snapshot(30, 0, 0) });
  equal(h.writes.length, 1, '30 应立即走新一轮读改写');
  equal(keyOf(h.writes[0].list, 'best_win').value, '30', '只能写最新 30');
  h.runTimers(true);
  equal(h.writes.length, 1, '重放旧定时器也不能补写 12');
  assert(h.writes.every(w => !w.list.some(x => x.key === 'best_win' && x.value === '12')), '任何位置都不得出现旧 12');
});

test('读在途收到新快照保持 single-flight,旧读不写且跟随最新值', () => {
  const h = boot({ manualReads: true });
  h.send({ type: 'syncScore', self: snapshot(12, 0, 0) });
  h.send({ type: 'syncScore', self: snapshot(30, 0, 0) });
  equal(h.reads.length, 1, '读未完成前不得并发第二次读');
  h.read(0, []);
  equal(h.reads.length, 2, '旧读结束后应跟随最新快照重读');
  equal(h.writes.length, 0, '过期 12 的读结果不得触发旧写');
  h.read(1, []);
  equal(h.writes.length, 1, '最新读成功后写一次');
  equal(h.writes[0].list[0].value, '30', '最终只能写 30');
});

test('写在途失败后的 follow-up 顺序为旧完成、重读、最新 30', () => {
  const h = boot({ manualWrites: true });
  h.send({ type: 'syncScore', self: snapshot(12, 0, 0) });
  h.send({ type: 'syncScore', self: snapshot(30, 0, 0) });
  equal(h.reads.length, 1, '写在途不得另起读');
  h.write(0, 'fail');
  equal(h.reads.length, 2, '旧写失败后应重读最新快照');
  equal(h.writes.length, 2, 'follow-up 应写最新值');
  equal(keyOf(h.writes[1].list, 'best_win').value, '30', '第二次写必须是 30');
  h.write(1, 'success');
  h.runTimers(true);
  h.send({ type: 'syncScore', self: snapshot(12, 0, 0) });
  equal(h.writes.length, 2, 'confirmed=30 后不得再写旧 12');
});

test('daily 只按来源当天取 max,过期/0 不写,缺日期仅正分兼容今天', () => {
  const current = boot({ remote: [{ key: 'daily_best', value: TODAY + '|20' }] });
  current.send({ type: 'syncScore', self: snapshot(0, 0, 12), daily_key: TODAY });
  equal(current.writes.length, 0, '同日 12 不得覆盖云端 20');
  current.send({ type: 'syncScore', self: snapshot(0, 0, 30), daily_key: TODAY });
  equal(keyOf(current.writes[0].list, 'daily_best').value, TODAY + '|30', '同日 30 应写最大值');

  const stale = boot();
  stale.send({ type: 'syncScore', self: snapshot(5, 0, 99), daily_key: '2020-01-01' });
  equal(stale.writes.length, 1, '有效 best 仍可写');
  equal(stale.writes[0].list.length, 1, '过期 daily 不得夹带');
  equal(stale.writes[0].list[0].key, 'best_win', '过期消息只能写 best');

  const zero = boot();
  zero.send({ type: 'syncScore', self: snapshot(0, 0, 0), daily_key: TODAY });
  zero.send({ type: 'syncScore', self: snapshot(0, 0, 7), daily_key: '' });
  equal(zero.writes.length, 0, '0 分和显式空日期都不能创造每日记录');

  const compat = boot();
  compat.send({ type: 'syncScore', self: snapshot(0, 0, 7) });
  equal(compat.writes.length, 1, '旧调用方正 daily 应兼容');
  equal(keyOf(compat.writes[0].list, 'daily_best').value, TODAY + '|7', '缺日期时仅为新正分推导今天');
});

test('showRank 自带 self 会重试同步,好友失败不影响云同步', () => {
  const h = boot({ writeResults: ['fail', 'success'], friendFail: true });
  const self = snapshot(30, 4, 8);
  h.send({ type: 'syncScore', self, daily_key: TODAY });
  equal(h.writes.length, 1, '独立 syncScore 首次写');
  equal(h.friendCalls(), 0, 'syncScore 不得依赖/触发好友拉取');
  h.send({ type: 'showRank', tab: 'best_win', w: 600, h: 520, self, daily_key: TODAY });
  equal(h.writes.length, 2, '打开 rank 应立即重试失败快照');
  equal(h.friendCalls(), 1, '打开 rank 仍按原路径拉一次好友');
  assert(h.drawn.some(t => t.indexOf('friend real error') >= 0), '好友真实错误仍应绘制');
  h.runTimers(true);
  equal(h.writes.length, 2, '旧重试定时器不得造成第三次写');
});

test('云 API 同步抛错被捕获:读抛错零写重试,写抛错不推进 confirmed', () => {
  const r = boot({ throwRead: true });
  r.send({ type: 'syncScore', self: snapshot(100, 20, 9), daily_key: TODAY });
  equal(r.errors.length, 0, '读 API 同步抛错不应冒泡');
  equal(r.reads.length, 1, '读抛错应先尝试一次');
  equal(r.writes.length, 0, '读抛错绝不能进入写');
  r.runTimers(false);
  equal(r.reads.length, 4, '读抛错也受有界重试上限约束');
  equal(r.writes.length, 0, '所有读抛错仍保持零写');

  const w = boot({ throwWrite: true });
  w.send({ type: 'syncScore', self: snapshot(12, 0, 0), daily_key: TODAY });
  equal(w.errors.length, 0, '写 API 同步抛错不应冒泡');
  equal(w.writes.length, 1, '写抛错应尝试一次');
  w.runTimers(false);
  equal(w.writes.length, 4, '写抛错后不能在 confirmed 推进下误以为成功');
  assert(w.writes.every(x => keyOf(x.list, 'best_win').value === '12'),
    '重试应继续写同一目标值');
});

test('缺少 get/setUserCloudStorage 的现有 mock 安静 no-op 且可画 rank', () => {
  const h = boot({ cloud: false, friendFail: true });
  h.send({ type: 'showRank', tab: 'best_win', w: 600, h: 520, self: snapshot(18, 2, 0) });
  equal(h.errors.length, 0, '缺云 API 不应让消息处理抛错');
  assert(h.drawn.some(t => t === '我'), '缺云 API 仍应画自己的兜底行');
  assert(h.drawn.some(t => t.indexOf('+18') >= 0), '自己的分数仍应显示');
});

if (failures.length) {
  console.error('\n✗ 云同步协调器失败 ' + failures.length + ' 项:');
  for (const failure of failures) console.error('   - ' + failure);
  process.exit(1);
}
console.log('\n✓ 云同步协调器 ' + passed + ' 组测试全部通过');
