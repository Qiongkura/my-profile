/* 弹弹弹珠吧 - 轻量物理引擎 (命名空间: MG.physics)
 * 处理:圆球(动态) vs 圆(静态/移动) vs 线段(墙/隔板) vs 圆球之间的碰撞。
 * 零依赖、无 DOM,可在浏览器 / 微信小游戏 / 抖音小游戏直接运行。
 */
(function (root) {
  'use strict';
  var MG = root.MG || (root.MG = {});

  function World(opts) {
    opts = opts || {};
    this.g = opts.gravity != null ? opts.gravity : 2100;
    this.maxSpeed = opts.maxSpeed != null ? opts.maxSpeed : 1500;
    this.airDrag = opts.airDrag != null ? opts.airDrag : 0.08;
    this.hz = opts.hz || 0;
    this._ticks = 0;
    this.balls = [];
    this.circles = [];   // {x,y,r,kind,e,boost,vx,vy,disabled}
    this.segs = [];      // {x1,y1,x2,y2,half,e,kind}
    this.onEvent = null; // function({type, ...})
  }

  World.prototype.addBall = function (b) {
    if (!this.balls.length) this._ticks = 0;
    b.vx = b.vx || 0; b.vy = b.vy || 0;
    b.roll = b.roll || 0;
    b.spin = b.spin || 0;
    b.dead = false;
    this.balls.push(b);
    return b;
  };

  World.prototype.addCircle = function (c) { this.circles.push(c); return c; };

  /* 预计算静态线段的几何量,避免每帧 12 子步内重复开方 */
  World.prototype.addSeg = function (s) {
    var sx = s.x2 - s.x1, sy = s.y2 - s.y1;
    var len2 = sx * sx + sy * sy;
    var len = Math.sqrt(len2) || 1;
    s._sx = sx;
    s._sy = sy;
    s._len2 = len2;
    s._invLen2 = len2 > 0 ? 1 / len2 : 0;
    s._ux = sx / len;
    s._uy = sy / len;
    s._left = Math.min(s.x1, s.x2) - s.half;
    s._right = Math.max(s.x1, s.x2) + s.half;
    s._top = Math.min(s.y1, s.y2) - s.half;
    s._bottom = Math.max(s.y1, s.y2) + s.half;
    this.segs.push(s);
    return s;
  };

  World.prototype.step = function (dt, sub) {
    if (!this.balls.length) return;
    sub = sub || 1;
    var h = dt / sub;
    /* 球台使用固定物理时钟。只积累不足一小步的余量,不把它摊进每一帧。
     * 未指定 hz 时保留独立 World 的 dt/sub 接口。 */
    if (this.hz) {
      this._ticks += dt * this.hz;
      sub = Math.floor(this._ticks + 1e-9);
      this._ticks -= sub;
      h = 1 / this.hz;
    }
    for (var i = 0; i < sub; i++) this._sub(h);
    /* 原地紧缩清理 dead 球(无死亡球时零数组分配) */
    var balls = this.balls;
    var n = balls.length;
    if (n > 0) {
      var write = 0;
      for (var j = 0; j < n; j++) {
        if (!balls[j].dead) {
          if (write !== j) balls[write] = balls[j];
          write++;
        }
      }
      if (write !== n) balls.length = write;
    }
  };

  /* roll = 角速度 × 半径。实心球的 I = 2mr²/5,消掉接触面滑移只需
   * 2/7 的切向速度差。摩擦冲量受法向冲量限制,轻擦不会像正撞一样刹停。 */
  function impact(b, nx, ny, vn, vt, bounce, friction) {
    var normal = bounce - vn;
    var limit = friction * normal;
    var tangent = Math.max(-limit, Math.min(limit, (b.roll - vt) * (2 / 7)));
    b.vx += nx * normal - ny * tangent;
    b.vy += ny * normal + nx * tangent;
    b.roll -= 2.5 * tangent;
  }

  /* 只打破球恰好静止在圆顶的平衡,沿原本要滚下的一侧给极小初速。 */
  function unbalance(b, nx, ny, preferred) {
    if (ny > -0.999 || Math.abs(b.vx) > 5 || Math.abs(b.vy) > 5 || b.balanceCd > 0) return;
    var side = preferred || (Math.abs(nx) > 0.001 ? nx : b.vx);
    var impulse = side < 0 ? -9 : 9;
    b.vx -= ny * impulse;
    b.vy += nx * impulse;
    b.balanceCd = 0.35;
  }

  World.prototype._sub = function (h) {
    var balls = this.balls, i, b;
    var damp = 1 - this.airDrag * h;

    for (i = 0; i < balls.length; i++) {
      b = balls[i];
      if (b.dead) continue;
      b.vy += this.g * h;
      b.vx *= damp; b.vy *= damp;
      b.roll *= 1 - 0.65 * h;
      /* 擦碰发生前后的角速度不同,与位移一起按物理子步积分。 */
      if (b.r > 0) b.spin += b.roll * h / b.r;
      if (Math.abs(b.spin) > 2 * Math.PI) b.spin %= 2 * Math.PI;
      if (b.bumperCd > 0) b.bumperCd -= h;
      if (b.balanceCd > 0) b.balanceCd -= h;
      var sp = b.vx * b.vx + b.vy * b.vy;
      if (sp > this.maxSpeed * this.maxSpeed) { var k = this.maxSpeed / Math.sqrt(sp); b.vx *= k; b.vy *= k; }
      b.x += b.vx * h; b.y += b.vy * h;
    }

    // 球 vs 圆(钉/弹射器)
    for (i = 0; i < balls.length; i++) {
      b = balls[i];
      if (b.dead) continue;
      var cs = this.circles;
      for (var j = 0; j < cs.length; j++) {
        var c = cs[j];
        if (c.disabled) continue;
        var dx = b.x - c.x, dy = b.y - c.y;
        var R = b.r + c.r;
        var d2 = dx * dx + dy * dy;
        if (d2 >= R * R) continue;
        var d = Math.sqrt(d2);
        var nx = d ? dx / d : 0, ny = d ? dy / d : -1;
        b.x = c.x + nx * R; b.y = c.y + ny * R;

        var mvx = c.vx || 0, mvy = c.vy || 0;
        var rvx = b.vx - mvx, rvy = b.vy - mvy;
        var vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          var e = c.e != null ? c.e : (c.kind === 'bumper' ? 0.35 : 0.5);
          var bumper = c.kind === 'bumper';
          /* 小速度压低恢复系数,避免静止接触反复发声。弹柱冷却跟球走,
           * 预演与真球共享的几何体上不能存影响下一次碰撞的状态。 */
          var bounce = -vn * e * Math.min(1, Math.max(0, (-vn - 40) / 140));
          var fired = bumper && c.boost > 0 && -vn >= 130 && !(b.bumperCd > 0);
          if (fired) {
            bounce = Math.max(bounce, c.boost);
            b.bumperCd = 0.45;
          }
          impact(b, nx, ny, vn, rvy * nx - rvx * ny, bounce, bumper ? 0.09 : 0.055);
          unbalance(b, nx, ny, c.slideDir);
          if (-vn > 60 && (bumper || c.kind === 'peg')) {
            this._emit({ type: c.kind, x: c.x, y: c.y, ball: b, circle: c, speed: -vn, fired: fired });
          }
        }
      }
    }

    // 球 vs 球
    for (i = 0; i < balls.length; i++) {
      var b1 = balls[i];
      if (b1.dead) continue;
      for (var k2 = i + 1; k2 < balls.length; k2++) {
        var b2 = balls[k2];
        if (b2.dead) continue;
        var ddx = b2.x - b1.x, ddy = b2.y - b1.y;
        var RR = b1.r + b2.r;
        var dd2 = ddx * ddx + ddy * ddy;
        if (dd2 >= RR * RR || dd2 === 0) continue;
        var dd = Math.sqrt(dd2);
        var nnx = ddx / dd, nny = ddy / dd;
        var overlap = RR - dd;
        b1.x -= nnx * overlap / 2; b1.y -= nny * overlap / 2;
        b2.x += nnx * overlap / 2; b2.y += nny * overlap / 2;
        var rv = (b2.vx - b1.vx) * nnx + (b2.vy - b1.vy) * nny;
        if (rv < 0) {
          var imp = -(1 + 0.68) * rv / 2;
          b1.vx -= imp * nnx; b1.vy -= imp * nny;
          b2.vx += imp * nnx; b2.vy += imp * nny;
          if (-rv > 60) this._emit({ type: 'ballball', x: b1.x + nnx * b1.r, y: b1.y + nny * b1.r });
        }
      }
    }

    // 球 vs 线段(墙 / 隔板)
    for (i = 0; i < balls.length; i++) {
      b = balls[i];
      if (b.dead) continue;
      var sg = this.segs;
      for (var m = 0; m < sg.length; m++) {
        var s = sg[m];
        if (b.x < s._left - b.r || b.x > s._right + b.r ||
            b.y < s._top - b.r || b.y > s._bottom + b.r) continue;
        var sx = s._sx != null ? s._sx : (s.x2 - s.x1);
        var sy = s._sy != null ? s._sy : (s.y2 - s.y1);
        var invLen2 = s._invLen2 != null ? s._invLen2 : ((sx * sx + sy * sy) > 0 ? 1 / (sx * sx + sy * sy) : 0);
        var t = invLen2 > 0 ? ((b.x - s.x1) * sx + (b.y - s.y1) * sy) * invLen2 : 0;
        t = t < 0 ? 0 : (t > 1 ? 1 : t);
        var px = s.x1 + sx * t, py = s.y1 + sy * t;
        var ex = b.x - px, ey = b.y - py;
        var RS = b.r + s.half;
        var e2 = ex * ex + ey * ey;
        if (e2 >= RS * RS) continue;
        var ed = Math.sqrt(e2);
        var qnx, qny;
        if (ed > 0.0001) {
          qnx = ex / ed; qny = ey / ed;
        } else {
          var ux = s._ux != null ? s._ux : 1;
          var uy = s._uy != null ? s._uy : 0;
          qnx = -uy; qny = ux;
        }
        b.x = px + qnx * RS; b.y = py + qny * RS;
        var svn = b.vx * qnx + b.vy * qny;
        if (svn < 0) {
          var se = s.e != null ? s.e : 0.4;
          /* 高速正撞时柜壁吸收更多能量。只衰减法向反弹,沿轨滑行不受影响。 */
          if (s.kind === 'wall' && -svn > 1200) se *= Math.sqrt(1200 / -svn);
          var vt = b.vy * qnx - b.vx * qny;
          var mu = s.friction != null ? 1 - s.friction : (s.kind === 'rail' ? 0.02 : 0.035);
          impact(b, qnx, qny, svn, vt, -svn < 40 ? 0 : -se * svn, mu);
          if (s.kind === 'wall' && -svn > 380) {
            this._emit({ type: 'wall', x: px, y: py, ball: b, speed: -svn });
          }
        }

        if (t <= 0 || t >= 1) unbalance(b, qnx, qny);
      }
    }

    /* 结算后统一限速 */
    for (i = 0; i < balls.length; i++) {
      b = balls[i];
      if (b.dead) continue;
      var sp2 = b.vx * b.vx + b.vy * b.vy;
      if (sp2 > this.maxSpeed * this.maxSpeed) { var k3 = this.maxSpeed / Math.sqrt(sp2); b.vx *= k3; b.vy *= k3; }
    }
  };

  World.prototype._emit = function (e) {
    if (this.onEvent) this.onEvent(e);
  };

  MG.physics = {
    World: World
  };
})(typeof GameGlobal !== 'undefined' ? GameGlobal : (typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this)));
