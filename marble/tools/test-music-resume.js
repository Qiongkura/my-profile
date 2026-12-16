/* 背景音乐续播回归测试
 * 断言:暂停→继续、前后台切换、静音→取消静音,都不允许重置 src(即不从开头重放);
 *       只有真正换曲目时才允许重设 src。
 * 用法: node tools/test-music-resume.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

/* 假 InnerAudioContext:记录 src 被赋值的次数 */
function makeInner() {
  const el = {
    src: '', loop: false, volume: 1, paused: true,
    srcSets: 0, playCalls: 0, pauseCalls: 0, stopCalls: 0,
    play() { this.playCalls++; this.paused = false; },
    pause() { this.pauseCalls++; this.paused = true; },
    stop() { this.stopCalls++; this.paused = true; }
  };
  let _src = '';
  Object.defineProperty(el, 'src', {
    get() { return _src; },
    set(v) { _src = v; el.srcSets++; }
  });
  return el;
}

function run() {
  const sandbox = { console, Math, Date, JSON };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);

  const inners = [];
  const platform = {
    name: 'wechat',
    isMinigame: true,
    storage: { _d: {}, get(k, d) { return k in this._d ? this._d[k] : d; }, set(k, v) { this._d[k] = v; } },
    loadSubpackage(pkg, cb) { cb(true); },
    createInnerAudio() { const e = makeInner(); inners.push(e); return e; }
  };

  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/game/music.js'), 'utf8'), ctx, { filename: 'music.js' });
  const M = sandbox.MG.music;

  const fails = [];
  const ok = (cond, msg) => { if (!cond) fails.push(msg); };

  M.init(platform);
  M.unlock();
  const el = inners[0];
  ok(!!el, 'unlock 后应创建 InnerAudio');
  if (!el) return fails;
  const afterUnlock = el.srcSets;
  ok(afterUnlock === 1, 'unlock 应只设置一次 src,实际 ' + afterUnlock);
  ok(el.playCalls === 1, 'unlock 后应播放一次');

  /* 1. 暂停 → 继续 */
  const s0 = el.stopCalls;
  M.pause();
  ok(el.pauseCalls === 1, 'pause() 应调用 InnerAudio.pause(),实际 ' + el.pauseCalls);
  ok(el.stopCalls === s0, 'pause() 不应调用 stop()(实际 +' + (el.stopCalls - s0) + ')');
  M.play();
  ok(el.srcSets === afterUnlock, '暂停后继续不应重设 src(实际 ' + el.srcSets + ',期望 ' + afterUnlock + ')');
  ok(el.playCalls === 2, '继续后应再次 play');

  /* 2. 前后台切换 */
  const beforeSuspend = el.srcSets;
  const s1 = el.stopCalls;
  M.suspend();
  ok(el.stopCalls === s1, 'suspend() 不应调用 stop()(实际 +' + (el.stopCalls - s1) + ')');
  M.resumeIfNeeded();
  ok(el.srcSets === beforeSuspend, '前后台切换不应重设 src(实际 ' + el.srcSets + ')');

  /* 3. 静音 → 取消静音 */
  const beforeMute = el.srcSets;
  M.setMuted(true);
  M.setMuted(false);
  ok(el.srcSets === beforeMute, '静音开关不应重设 src(实际 ' + el.srcSets + ')');

  /* 4. 换曲目:必须重设 src */
  const beforeNext = el.srcSets;
  M.next();
  ok(el.srcSets === beforeNext + 1, '换曲目应重设 src 一次(实际 +' + (el.srcSets - beforeNext) + ')');

  /* 5. 重复 play() 幂等,不应反复重载 */
  const beforeRepeat = el.srcSets;
  M.play(); M.play(); M.play();
  ok(el.srcSets === beforeRepeat, '重复 play() 不应重设 src(实际 +' + (el.srcSets - beforeRepeat) + ')');

  return fails;
}

const fails = run();
if (fails.length) {
  console.error('✗ 失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('✓ 背景音乐续播测试全部通过');
