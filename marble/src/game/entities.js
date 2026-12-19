/* 弹弹弹珠吧 - 实体 (命名空间: MG.entities) */
(function (root) {
  'use strict';
  var MG = root.MG || (root.MG = {});
  var CFG = MG.config;

  /* 一颗弹珠(动态球体,物理世界里由 World 驱动;构造期完整初始化字段以固定对象形状) */
  function Marble(x, y, vx, vy, skin) {
    this.x = x;
    this.y = y;
    this.vx = vx;
    this.vy = vy;
    this.r = CFG.ballR;
    this.skin = skin || 0;
    this.style = null;
    this.spin = 0;
    this.roll = 0;
    this.bumperCd = 0;
    this.hitPin = false;
    this.nudges = 0;
    this.nudgeReady = true;
    this.lastNudge = -1;
    this.bet = 1;
    this.mult = 2;
    this.dead = false;
    this.age = 0;
    this.refundT = 0;
    this.stuckTotal = 0;
    this.rescueCd = 0;
    this.rescues = 0;
    this.balanceCd = 0;
    this.wallSndT = 0;
    this.pegSndT = 0;
    this.trail = [];
    this.trailT = 0;
    /* 轨迹录制:扁平的 [x0,y0,x1,y1,...],只在需要回放的球上开启。
     * 用扁平数组而不是 {x,y} 对象,是为了避免一颗球几百个临时对象
     * 在移动端反复触发 GC。null 表示这颗球不录。 */
    this.path = null;
    this.pathN = 0;      /* 已录点数 */
  }

  MG.entities = { Marble: Marble };
})(typeof GameGlobal !== 'undefined' ? GameGlobal : (typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this)));
