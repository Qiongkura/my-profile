/* 发射手感 / 固定步长 / 碰撞 / 拨球。用真实平台事件和游戏逻辑,跳过绘制与音频设备。 */
'use strict';
const assert = require('assert').strict;
const path = require('path');
const { DIR } = require('./test-target');

const events = {};
const listen = (type, cb) => { events[type] = cb; };
const canvas = { style: {}, getContext() { return {}; }, addEventListener: listen };
global.GameGlobal = global;
global.window = { PointerEvent: function () {}, addEventListener: listen, innerWidth: 375 };
global.document = { readyState: 'loading', getElementById: () => canvas, addEventListener: listen };
require(path.join(DIR, 'game.js'));
const { MG } = global;
MG.Game.prototype.buildBg = () => {};
MG.music.play = MG.music.unlock = MG.audio.play = () => {};

function boot(height = 1334) {
  window.innerHeight = height / 2;
  canvas.width = 0;
  const g = new MG.Game(MG.platform.create());
  g.playRandom = MG.util.mulberry32(4817);
  g.startGame();
  return g;
}
function pointer(type, x, y, id = 1) {
  events['pointer' + type]({ button: 0, pointerId: id, clientX: x / 2, clientY: y / 2, preventDefault() {} });
}
function key(type, code, repeat = false) {
  events['key' + type]({ code, repeat, preventDefault() {} });
}

/* 每帧时长不同,同一时刻的位置、速度、自转以及最终洞号都应相同。 */
function fly(height, power, frames) {
  const g = boot(height);
  let hole = -1;
  const capture = g.captureHole;
  g.captureHole = function (m) {
    hole = Math.floor((m.x - g.board.innerX0) / g.board.pw);
    capture.call(this, m);
  };
  g.launch(power);
  const m = g.world.balls[0];
  const sample = [];
  for (let i = 0, t = 0; g.world.balls.length && t < 7; i++) {
    const dt = frames[i % frames.length];
    g.update(dt);
    t += dt;
    if (Math.abs(t - 0.5) < 1e-8) sample.push(m.x, m.y, m.vx, m.vy, m.roll, m.spin);
  }
  assert.equal(sample.length, 6);
  assert.ok(hole >= 0 && hole < 13 && !m.rescues, '应自然入洞: ' + [height, power, frames]);
  return { sample, hole };
}
for (const height of [1200, 1334, 1560]) {
  for (const power of [0.4, 0.53, 0.75, 0.96]) {
    const baseline = fly(height, power, [1 / 60]);
    for (const dt of [[1 / 30], [1 / 90], [1 / 120], [1 / 144], [0.013, 0.016, 0.021]]) {
      assert.deepEqual(fly(height, power, dt), baseline);
    }
  }
}

/* 轻擦不凭空横推。硬碰能产生自转,普通钉不能给球加能量。 */
for (const vy of [70, 450]) {
  const w = new MG.physics.World({ gravity: 0, airDrag: 0, hz: 720 });
  w.addCircle({ kind: 'peg', x: 0, y: 0, r: 9, e: 0.36 });
  const m = w.addBall(new MG.entities.Marble(0, -24, 80, vy));
  w.step(1 / 720);
  assert.ok(m.vx > 0 && m.vx < 80 && m.vy < 0 && m.roll > 0);
  assert.ok(m.vx ** 2 + m.vy ** 2 + 0.4 * m.roll ** 2 <= 80 ** 2 + vy ** 2);
}
{
  const w = new MG.physics.World({ gravity: 2000, hz: 720 });
  w.addCircle({ kind: 'peg', x: 0, y: 0, r: 9 });
  const m = w.addBall(new MG.entities.Marble(0, -24, 0, 0));
  for (let i = 0; i < 60; i++) w.step(1 / 60);
  assert.ok(m.y > 0, '钉顶静止的球应该自行滚下');
}
{
  const w = new MG.physics.World({ gravity: 0, maxSpeed: 3400, airDrag: 0, hz: 720 });
  w.addSeg({ kind: 'wall', x1: 0, y1: 0, x2: 0, y2: 300, half: 7, e: 0.45 });
  function rebound(speed) {
    w.balls.length = 0;
    const m = w.addBall(new MG.entities.Marble(22, 100, -speed, 0));
    w.step(1 / 720);
    assert.equal(m.x, 22);
    return m.vx / speed;
  }
  const slow = rebound(500), fast = rebound(2500);
  assert.ok(Math.abs(slow - 0.45) < 1e-8 && fast > 0 && fast < slow, '高速撞墙要吸收更多能量');
}

/* 发射点和初始握把不动。行程向下扩展,拉满时留有压簧和屏幕底部的空间。 */
for (const h of [1200, 1334, 1560]) {
  for (const daily of [false, true]) {
    const g = boot(h);
    if (daily) g.startDaily();
    const b = g.board, lane = b.lane, r = lane.plunger;
    const m = g.loadedBall();
    assert.equal(m.x, lane.cx);
    assert.equal(m.y, b.floorY - 26);
    assert.equal(m.y, b.holeY);
    assert.equal(m.y + m.r, r.tipY);
    assert.equal(r.gripY, b.floorY - 1);
    assert.ok(r.stroke >= 180);
    assert.ok(r.gripY + r.stroke + 9 + 36 <= r.guideY);
    assert.ok(r.guideY + 6 <= b.H - 16);
  }
}

/* 右侧拉杆只看位移。停住不变,往回送减力,完全推回不扣珠。 */
{
  const g = boot(), bank = g.bank;
  const { cx: x, plunger: { gripY: y, stroke } } = g.board.lane;
  let stops = 0;
  g.platform.vibrate = () => { stops++; };
  pointer('down', x, y);
  for (let i = 0; i < 30; i++) g.update(1 / 60);
  assert.equal(g.chargePower(), 0);
  // 375 宽屏的旧满力距离是 22px,现在还不到四分之一。
  assert.equal(g.view.scale * stroke, 96);
  pointer('move', x, y + 44);
  assert.ok(g.chargePower() > 0.2 && g.chargePower() < 0.25);
  for (let d = 0; d <= stroke; d += 2) {
    pointer('move', x, y + d);
    assert.equal(g.plungerOffset(), d);
    assert.equal(g.chargePower(), d / stroke);
  }
  pointer('move', x, y + 0.7 * stroke);
  for (let i = 0; i < 60; i++) g.update(1 / 60);
  assert.ok(Math.abs(g.chargePower() - 0.7) < 1e-8);
  assert.ok(Math.abs(g.plungerOffset() - 0.7 * stroke) < 1e-8);
  pointer('move', x, y + stroke + 4);
  pointer('move', x, y + stroke + 10);
  assert.equal(g.chargePower(), 1);
  assert.equal(g.plungerOffset(), stroke);
  assert.equal(stops, 1);
  pointer('move', x, y + stroke / 2);
  assert.equal(g.chargePower(), 0.5);
  pointer('move', x, y - 4);
  assert.equal(g.chargePower(), 0);
  pointer('up', x, y);
  assert.equal(g.bank, bank);
  assert.equal(g.launched, 0);
  assert.equal(g.world.balls.length, 0);
}

/* 拖动时只有杆和弹簧在动,松手后杆头回位才触发一次撞击。 */
function springShot(hz) {
  const g = boot(), bank = g.bank;
  const lane = g.board.lane, r = lane.plunger;
  const x = lane.cx, y = r.gripY;
  const ready = g.loadedBall();
  const sounds = [];
  const play = MG.audio.play;
  MG.audio.play = name => sounds.push(name);
  assert.equal(ready.y + ready.r, r.tipY);
  pointer('down', x, y);
  for (const d of [1, 7, r.stroke * 0.6, r.stroke / 3, r.stroke - 1, r.stroke]) {
    pointer('move', x + 3, y + d);
    assert.ok(Math.abs(g.plungerOffset() - d) < 1e-8);
    assert.equal(g.loadedBall(), ready);
    assert.equal(ready.y, lane.spawn.y);
  }
  pointer('up', x, y + r.stroke);
  const m = g.world.balls[0];
  assert.equal(m, ready);
  assert.equal(g.plungerOffset(), r.stroke);
  assert.equal(m.vy, 0);
  assert.equal(g.bank, bank - 1);
  assert.equal(g.launched, 1);
  assert.equal(sounds.includes('launch'), false);
  const steps = Math.round(hz * MG.config.launcher.returnTime);
  let lastOffset = r.stroke;
  for (let i = 1; i < steps; i++) {
    g.update(1 / hz);
    const offset = g.plungerOffset();
    assert.ok(offset > 0 && offset < lastOffset);
    assert.equal(m.y, lane.spawn.y);
    assert.equal(m.vy, 0);
    assert.equal(m.age, 0);
    assert.equal(sounds.includes('launch'), false);
    lastOffset = offset;
  }
  g.update(1 / hz);
  assert.equal(g.plungerOffset(), 0);
  assert.equal(m.y + m.r, r.tipY);
  assert.ok(m.vy < -3300);
  assert.equal(g.launcherPulse, 1);
  for (let i = 0; i < hz / 2; i++) g.update(1 / hz);
  assert.ok(m.y < lane.spawn.y || m.x < lane.x0);
  assert.equal(sounds.filter(s => s === 'launch').length, 1);
  assert.equal(g.launched, 1);
  MG.audio.play = play;
  return [m.x, m.y, m.vx, m.vy];
}
const springAt60 = springShot(60);
for (const hz of [30, 90, 120]) assert.deepEqual(springShot(hz), springAt60);

/* 击球落在两帧之间时,只把撞击后余下的时间计入飞行。 */
for (const frames of [[1 / 144], [0.013, 0.016, 0.021]]) {
  const g = boot(), { cx, plunger: r } = g.board.lane;
  pointer('down', cx, r.gripY);
  pointer('up', cx, r.gripY + r.stroke);
  const m = g.world.balls[0];
  let remain = MG.config.launcher.returnTime + 0.5;
  for (let i = 0; remain > 1e-9; i++) {
    const dt = Math.min(remain, frames[i % frames.length]);
    g.update(dt);
    remain -= dt;
  }
  assert.deepEqual([m.x, m.y, m.vx, m.vy], springAt60);
}

/* 回弹中暂停会冻结弹簧,恢复或误触不能重复扣珠。弱发回落停在两侧托珠唇之间。 */
{
  const g = boot(), bank = g.bank;
  const { cx, plunger: r, spawn } = g.board.lane;
  pointer('down', cx, r.gripY);
  pointer('up', cx, r.gripY + r.stroke * 0.3);
  const m = g.world.balls[0];
  g.update(1 / 60);
  const offset = g.plungerOffset();
  key('down', 'KeyP');
  for (let i = 0; i < 15; i++) g.update(1 / 60);
  assert.equal(g.plungerOffset(), offset);
  assert.equal(m.age, 0);
  key('down', 'KeyP');
  pointer('down', cx, r.gripY);
  pointer('up', cx, r.gripY + r.stroke);
  assert.equal(g.bank, bank - 1);
  assert.equal(g.launched, 1);
  let rose = false;
  for (let i = 0; i < 360 && g.world.balls.length; i++) {
    g.update(1 / 120);
    if (m.y < spawn.y - m.r) rose = true;
    assert.ok(m.y + m.r <= r.tipY + 0.01, '滚回不能穿过杆头');
  }
  assert.ok(rose && m.dead && g.bank === bank);
  assert.ok(Math.abs(m.x - cx) < 0.01);
  assert.equal(g.loadedBall().skin, m.skin);
  assert.equal(g.loadedBall().spin, m.spin);
  assert.equal(g.loadedBall().y + m.r, r.tipY);
}

/* 从 GO 上沿、中心和下沿起手,都能在屏内拉满。 */
for (const height of [1200, 1334, 1560]) {
  const g = boot(height);
  const goY = height - g.board.panelH + 148;
  for (const dy of [-43, 0, 43]) {
    pointer('down', 195, goY + dy);
    pointer('move', 195, height - 20);
    assert.equal(g.chargePower(), 1);
    pointer('up', 195, goY + dy);
  }
  assert.equal(g.launched, 0);
  pointer('down', 195, goY);
  pointer('move', 195, goY + 40);
  assert.equal(g.chargePower(), 0.5);
  pointer('up', 195, goY + 40);
  assert.equal(g.launched, 1);
  assert.equal(g.world.balls[0].vy, 0);
  for (let i = 0; i < 4; i++) g.update(1 / 60);
  assert.ok(g.world.balls[0].vy < -g.board.crestSpeed);
}

/* 按、拖、取消、失焦和指针捕获丢失,都不能多扣一颗。 */
{
  const g = boot(), bank = g.bank;
  pointer('down', 195, 1200);
  for (let i = 0; i < 30; i++) g.update(1 / 60);
  assert.equal(g.chargePower(), 0.8, 'GO 仍可长按蓄力');
  pointer('up', 195, 1053); // 旧的向上划手势不能再发射
  pointer('down', 195, 1200);
  pointer('cancel', 195, 1300);
  pointer('down', 195, 1200);
  events.lostpointercapture({ pointerId: 1 });
  key('down', 'Space');
  events.blur();
  key('up', 'Space');
  assert.equal(g.bank, bank);
  assert.equal(g.launched, 0);
  pointer('down', 195, 1200);
  pointer('up', 195, 1300); // 快速下拉,仅在抬起事件中收到最终坐标
  assert.equal(g.world.balls[0].vy, 0);
  for (let i = 0; i < 4; i++) g.update(1 / 60);
  assert.ok(g.world.balls[0].vy < -2000);
  assert.equal(g.launched, 1);
  assert.equal(g.bank, bank - 1);
}
{
  const g = boot(), bank = g.bank;
  pointer('down', 195, 1200);
  for (let i = 0; i < 6; i++) g.update(1 / 60);
  const pull = g.plungerOffset();
  pointer('up', 196, 1199);
  assert.equal(g.plungerOffset(), pull, 'GO 短按松手不应跳到另一个位置');
  for (let i = 0; i < 150; i++) g.update(1 / 60);
  assert.equal(g.bank, bank, '轻点滚回保留原来退珠规则');
  assert.equal(g.launched, 1);
  key('down', 'Space');
  key('up', 'Enter');
  // 蓄力过程中手指按下和松开不应打断键盘。
  pointer('down', 195, 1200);
  pointer('up', 195, 1200);
  for (let i = 0; i < 39; i++) g.update(1 / 60);
  assert.equal(g.chargePower(), 1);
  for (let i = 0; i < 4; i++) g.update(1 / 60);
  assert.equal(g.chargePower(), 1);
  assert.ok(g.charging);
  key('up', 'Space');
  assert.equal(g.launched, 2);
}

/* 拨球只改横向速度,在发射道、洞口、每日局和演示局禁用。 */
{
  const g = boot();
  g.launch(0.7);
  const m = g.world.balls[0], b = g.board, post = b.bumpers[0];
  const before = [g.bank, g.launched, g.litOrder.slice()];
  assert.equal(g.nudge(1), false);
  m.x = 310; m.y = b.capY - 55;
  assert.equal(g.nudge(1), false);
  const peg = b.pegs[0];
  Object.assign(m, { x: peg.x, y: peg.y - peg.r - m.r, vx: 0, vy: 260 });
  assert.equal(g.nudge(-1), false, '尚未接触第一排钉');
  g.world.step(1 / 720);
  assert.ok(m.hitPin && m.y < b.lane.top, '第一排钉的反弹也应进入可拨状态');
  g.mode = 'daily';
  assert.equal(g.nudge(1), false);
  g.mode = 'normal'; g.runIsDemo = true;
  assert.equal(g.nudge(1), false);
  g.runIsDemo = false;
  const { x, y, vx, vy } = m;
  pointer('down', 310, 650);
  pointer('move', 315, 652);
  assert.equal(m.nudges, 0);
  pointer('move', 235, 650);
  pointer('up', 220, 650);
  assert.deepEqual([m.x, m.y, m.vy], [x, y, vy]);
  assert.equal(m.vx, vx - MG.config.nudge.impulse);
  assert.equal(m.nudges, 1);
  assert.equal(g.nudge(1), false);

  function hit() {
    Object.assign(m, { x: post.x, y: post.y - post.r - m.r, vx: 0, vy: 200 });
    g.world.step(1 / 720);
  }
  hit();
  assert.ok(m.vy <= -post.boost && m.nudgeReady);
  hit();
  assert.ok(m.vy > -post.boost, '同一弹柱不能连续补能');
  assert.equal(g.nudge(1), false, '连按冷却');
  m.age += 0.5;
  key('down', 'ArrowRight', true);
  assert.equal(m.nudges, 1);
  key('down', 'ArrowRight');
  assert.ok(m.vx > 0 && m.nudges === 2);
  m.age += 0.5; m.bumperCd = 0;
  hit();
  assert.equal(g.nudge(-1), false, '每球最多两次');
  assert.deepEqual([g.bank, g.launched, g.litOrder], before);
}

/* 小游戏:第二根手指的松开不应发球。系统取消不计发数。 */
{
  global.wx = {
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667 }),
    createCanvas: () => canvas, getStorageSync() {}, setStorageSync() {},
    onTouchStart: listen.bind(null, 'start'), onTouchMove: listen.bind(null, 'move'),
    onTouchEnd: listen.bind(null, 'end'), onTouchCancel: listen.bind(null, 'cancel')
  };
  const g = boot();
  const one = { identifier: 1, clientX: 100, clientY: 600 };
  const two = { identifier: 2, clientX: 150, clientY: 420 };
  events.start({ touches: [one] });
  events.start({ touches: [one, two], changedTouches: [two] });
  events.end({ touches: [one], changedTouches: [two] });
  events.end({ touches: [one] });
  assert.ok(g.charging && !g.launched);
  events.cancel({ changedTouches: [one] });
  assert.ok(!g.charging && !g.launched);
  events.start({ touches: [one] });
  events.end({ touches: [two], changedTouches: [{ ...one, clientY: 645 }] });
  assert.equal(g.launched, 1);
  assert.equal(g.world.balls[0].vy, 0);
  for (let i = 0; i < 4; i++) g.update(1 / 60);
  assert.ok(g.world.balls[0].vy < -2000);
}
console.log('✓ 弹道帧率一致、摩擦自转、拉杆跟手、触珠时序、弱发归位、取消与暂停、拨球与弹柱、多指输入');
