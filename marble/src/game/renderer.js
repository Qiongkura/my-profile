/* 弹弹弹珠吧 - 机台渲染与背景烘焙模块 (命名空间: MG.renderer)
 * 从 marble-game.js 抽离静态机台烘焙 (buildBg)、局内动态渲染 (renderPlay) 与 LED 数码管 (drawSeg)。
 */
(function (root) {
  'use strict';
  var MG = root.MG || (root.MG = {});
  var CFG = MG.config;
  var U = MG.util;
  var C = CFG.colors;
  var TIER_CENTER = 500, TIER_WIDTH = 298;
  function ignoreTierTap() {}

  function buildBg(game) {
    var p = game.platform;
    var W = game.view.W, H = game.view.H;
    var b = game.board;
    var cw = p.canvas.width, ch = p.canvas.height;
    /* 复用同一张离屏画布,避免每次重建/换主题泄漏 ~5MB 纹理 */
    var off = game.bg;
    if (!off) {
      off = p.createOffscreen(cw, ch);
    } else if (off.width !== cw || off.height !== ch) {
      off.width = cw;
      off.height = ch;
    }
    var ctx = off.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    var ui = MG.ui;
    if (p.isMinigame) {
      ctx.fillStyle = C.cabYellowHi;
      ctx.fillRect(0, 0, cw, ch);
    }

    var s = game.view.scale * p.dpr;
    ctx.setTransform(s, 0, 0, s, game.view.offX * p.dpr, game.view.offY * p.dpr);

    /* ---- 机身 ---- */
    ui.rr(ctx, -3, -3, W + 6, H + 6, 34);
    var body = ctx.createLinearGradient(0, 0, 0, H);
    body.addColorStop(0, C.cabYellowHi);
    body.addColorStop(0.5, C.cabYellow);
    body.addColorStop(1, C.cabYellowLo);
    ctx.fillStyle = body;
    ctx.fill();

    /* 外框 */
    ui.rr(ctx, 8, 8, W - 16, H - 16, 28);
    ctx.strokeStyle = C.frame;
    ctx.lineWidth = 12;
    ctx.stroke();

    var tn = CFG.themeName;
    var ARC = tn === 'arcade';
    var NEON = tn === 'neon';
    var RICH = ARC || NEON;

    /* ---- 顶部标题面板 ---- */
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (ARC) {
      ui.drawStarSticker(ctx, 60, 120, 13, 0.2, 0.8);
      ui.drawStarSticker(ctx, 268, 44, 10, 0.5, 0.7);
      ui.drawStarSticker(ctx, 600, 40, 12, 0.1, 0.8);
      ui.drawStarSticker(ctx, 40, 240, 11, 0.7, 0.7);
      ui.drawStarSticker(ctx, 300, 250, 9, 0.3, 0.6);
      ui.drawPuppy(ctx, 152, (game.iconRowY || 42) + 80, 50);
      ctx.save();
      ctx.translate(452, 78);
      ctx.rotate(-0.025);
      ui.rr(ctx, -172, -38, 344, 76, 20);
      ctx.fillStyle = '#e8352e';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.stroke();
      ui.font(ctx, 46);
      ctx.fillStyle = '#ffffff';
      ctx.fillText('弹弹弹珠吧', 0, 2);
      ui.drawStarSticker(ctx, -146, 0, 9, 0, 0.95);
      ui.drawStarSticker(ctx, 146, 0, 9, 0, 0.95);
      ctx.restore();
    } else if (NEON) {
      ui.drawStarSticker(ctx, 56, 126, 11, 0.2, 0.45);
      ui.drawStarSticker(ctx, 282, 52, 9, 0.5, 0.45);
      ui.drawStarSticker(ctx, 646, 54, 12, 0.1, 0.55);
      ctx.save();
      ctx.translate(452, 82);
      ui.rr(ctx, -176, -38, 352, 76, 20);
      ctx.fillStyle = '#1d2038';
      ctx.fill();
      ctx.strokeStyle = C.ledGreen;
      ctx.lineWidth = 3;
      ctx.stroke();
      ui.font(ctx, 44);
      ctx.fillStyle = '#ffffff';
      ctx.fillText('弹弹弹珠吧', 0, -3);
      ui.font(ctx, 14, false);
      ctx.fillStyle = C.ledGreen;
      ctx.fillText('NEON NIGHT ARCADE', 0, 24);
      ctx.restore();
      var titleYN = Math.max(198, (game.iconRowY || 42) + 66);
      ui.font(ctx, 30);
      ctx.fillStyle = C.ledRed;
      ctx.fillText('霓虹夜市', 150, titleYN);
      ui.font(ctx, 15, false);
      ctx.fillStyle = C.dim;
      ctx.fillText('CYBER PINBALL', 150, titleYN + 34);
    } else {
      var titleY = Math.max(196, (game.iconRowY || 42) + 64);
      ui.font(ctx, 46);
      ctx.fillStyle = C.panelText;
      ctx.fillText('弹弹弹珠吧', 160, titleY);
      ui.font(ctx, 17, false);
      ctx.fillStyle = C.dim;
      ctx.fillText(tn === 'mint' ? 'MINT SODA EDITION' : 'MARBLE MACHINE', 160, titleY + 40);
    }

    /* 深色 LED 显示屏底座 */
    game._ledBank = { x: 300, y: 200, w: 200, h: 84 };
    game._ledTier = { x: 512, y: 200, w: 140, h: 84 };
    var leds = [game._ledBank, game._ledTier];
    var labels = ['弹珠库', '倍率'];
    for (var li = 0; li < 2; li++) {
      var lr = leds[li];
      ui.rr(ctx, lr.x, lr.y, lr.w, lr.h, 14);
      ctx.fillStyle = C.segBg;
      ctx.fill();
      if (NEON) {
        ctx.strokeStyle = C.segFrame;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ui.font(ctx, 16, false);
      ctx.fillStyle = C.ledLabel;
      ctx.fillText(labels[li], lr.x + lr.w / 2, lr.y + 20);
    }

    /* ---- 场地 ---- */
    var R2 = b.cornerL.r;
    function fieldPath(c) {
      c.beginPath();
      c.moveTo(b.fieldX0 + R2, b.ceilingY);
      c.lineTo(W - 15 - R2, b.ceilingY);
      c.arcTo(W - 15, b.ceilingY, W - 15, b.ceilingY + R2, R2);
      c.lineTo(W - 15, b.floorY - 6);
      c.lineTo(b.fieldX0, b.floorY - 6);
      c.lineTo(b.fieldX0, b.ceilingY + R2);
      c.arcTo(b.fieldX0, b.ceilingY, b.fieldX0 + R2, b.ceilingY, R2);
      c.closePath();
    }
    fieldPath(ctx);
    var field = ctx.createLinearGradient(0, b.ceilingY, 0, b.floorY);
    field.addColorStop(0, C.fieldTop);
    field.addColorStop(1, C.fieldBot);
    ctx.fillStyle = field;
    ctx.fill();

    if (RICH) {
      ctx.save();
      fieldPath(ctx);
      ctx.clip();
      var deco = [[120, 470, 16], [380, 430, 13], [560, 500, 15], [210, 700, 18], [480, 760, 14], [90, 950, 15], [340, 1000, 17], [560, 1010, 13], [160, 1150, 14], [420, 1180, 12]];
      for (var di = 0; di < deco.length; di++) {
        ui.drawStarSticker(ctx, deco[di][0], deco[di][1], deco[di][2], di * 0.7, NEON ? 0.18 : 0.5);
      }
      ctx.globalAlpha = NEON ? 0.14 : 0.28;
      ctx.fillStyle = C.glassShine;
      ctx.beginPath();
      ctx.moveTo(W * 0.16, b.ceilingY);
      ctx.lineTo(W * 0.4, b.ceilingY);
      ctx.lineTo(W * 0.12, b.floorY);
      ctx.lineTo(-W * 0.12, b.floorY);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(W * 0.52, b.ceilingY);
      ctx.lineTo(W * 0.6, b.ceilingY);
      ctx.lineTo(W * 0.32, b.floorY);
      ctx.lineTo(W * 0.24, b.floorY);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    /* ---- 静态圆钉烘焙进离屏层 ---- */
    for (var pi = 0; pi < b.pegs.length; pi++) {
      var spg = b.pegs[pi];
      if (RICH && spg.led) continue;
      ctx.beginPath();
      ctx.arc(spg.x + 1, spg.y + 2, spg.r, 0, U.TAU);
      ctx.fillStyle = NEON ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.07)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(spg.x, spg.y, spg.r, 0, U.TAU);
      ctx.fillStyle = C.pegBody;
      ctx.fill();
      ctx.strokeStyle = C.pegRim;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    /* ---- 发射道槽 ---- */
    ctx.fillStyle = C.laneSlot;
    ctx.fillRect(b.lane.x0 + 8, b.lane.top, (W - 28) - (b.lane.x0 + 8), b.lane.floorY - b.lane.top);
    ctx.fillStyle = C.laneEdge;
    ctx.fillRect(b.lane.x0 - 7, b.lane.top, 14, b.lane.floorY - b.lane.top);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = C.trackMain;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(b.fieldX0, b.floorY - 56);
    ctx.lineTo(b.fieldX0, b.cornerL.cy);
    ctx.arc(b.cornerL.cx, b.cornerL.cy, b.cornerL.r, Math.PI, Math.PI * 1.5, false);
    ctx.lineTo(b.cornerR.cx, b.ceilingY);
    ctx.arc(b.cornerR.cx, b.cornerR.cy, b.cornerR.r, Math.PI * 1.5, Math.PI * 2, false);
    ctx.lineTo(W - 21, b.floorY - 56);
    ctx.stroke();
    ctx.strokeStyle = C.trackHi;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();

    /* 墙边斜挡板 */
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = C.trackMain;
    ctx.lineWidth = 10;
    for (var wi = 0; wi < b.walls.length; wi++) {
      var wsg = b.walls[wi];
      if (wsg.kind !== 'deflector') continue;
      ctx.beginPath();
      ctx.moveTo(wsg.x1, wsg.y1);
      ctx.lineTo(wsg.x2, wsg.y2);
      ctx.stroke();
    }
    ctx.restore();

    /* 弹道内墙顶圆帽 */
    ctx.beginPath();
    ctx.arc(b.lane.x0, b.lane.top, 8, 0, U.TAU);
    ctx.fillStyle = C.capDot;
    ctx.fill();

    /* ---- 边框 LED 灯带(复古与霓虹主题静态底) ---- */
    if (RICH) {
      for (var bi = 0; bi < b.borderLeds.length; bi++) {
        var bd = b.borderLeds[bi];
        var col = bd.color === 'red' ? C.ledRed : C.ledGreen;
        ctx.beginPath();
        ctx.arc(bd.x, bd.y, 7, 0, U.TAU);
        ctx.fillStyle = C.ledDim;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(bd.x, bd.y, 4.5, 0, U.TAU);
        ctx.fillStyle = col;
        ctx.globalAlpha = NEON ? 0.65 : 0.55;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    /* ---- 洞口条 ---- */
    ui.rr(ctx, b.fieldX0 - 8, b.floorY - 58, b.fieldRight - b.fieldX0 + 16, 66, 16);
    if (RICH) {
      var rail = ctx.createLinearGradient(0, b.floorY - 58, 0, b.floorY + 8);
      rail.addColorStop(0, C.railHi);
      rail.addColorStop(1, C.rail);
      ctx.fillStyle = rail;
      ctx.fill();
      ctx.strokeStyle = NEON ? 'rgba(0,229,255,0.28)' : 'rgba(90,55,15,0.6)';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.fillStyle = C.rail;
      ctx.fill();
    }

    for (var hi = 0; hi < b.holes.length; hi++) {
      var hk = b.holes[hi];
      ctx.beginPath();
      ctx.ellipse(hk.cx, b.holeY, b.pw * 0.5 - 6, 14, 0, 0, U.TAU);
      ctx.fillStyle = C.holeDark;
      ctx.fill();
      ctx.strokeStyle = C.holeStroke;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    /* 隔针 */
    for (var dvi = 0; dvi < b.dividers.length; dvi++) {
      var dv = b.dividers[dvi];
      ctx.strokeStyle = C.dividerLine;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(dv.x1, dv.y1);
      ctx.lineTo(dv.x1, b.floorY);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(dv.x1, dv.y1, 5.5, 0, U.TAU);
      ctx.fillStyle = C.capFill;
      ctx.fill();
      ctx.strokeStyle = C.capStroke;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    /* ---- 操作台 ---- */
    var panelY = H - b.panelH;
    ui.rr(ctx, 8, panelY, W - 12, H - panelY - 4, 24);
    if (RICH) {
      var panel = ctx.createLinearGradient(0, panelY, 0, H);
      panel.addColorStop(0, C.cabYellowHi);
      panel.addColorStop(1, C.cabYellow);
      ctx.fillStyle = panel;
      ctx.fill();
      ctx.strokeStyle = C.frame;
      ctx.lineWidth = NEON ? 3 : 6;
      ctx.stroke();
    } else {
      ctx.fillStyle = C.cabYellowHi;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.06)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.textAlign = 'left';
    ui.font(ctx, 22);
    ctx.fillStyle = C.panelText;
    ctx.fillText('弹珠库', 46, panelY + 40);

    /* GO 按钮底座 */
    game._go = { x: 195, y: panelY + 148, r: 44 };
    if (ARC) {
      ctx.beginPath();
      ctx.arc(game._go.x, game._go.y, game._go.r + 12, 0, U.TAU);
      var rim = ctx.createLinearGradient(game._go.x - 56, game._go.y - 56, game._go.x + 56, game._go.y + 56);
      rim.addColorStop(0, '#e8eaee');
      rim.addColorStop(0.5, '#b9bcc4');
      rim.addColorStop(1, '#8f939e');
      ctx.fillStyle = rim;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(game._go.x, game._go.y, game._go.r, 0, U.TAU);
      ctx.fillStyle = 'rgba(70,40,8,0.3)';
      ctx.fill();
    } else {
      ctx.save();
      ctx.shadowColor = NEON ? 'rgba(255,61,139,0.35)' : 'rgba(40,35,25,0.22)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 6;
      ctx.beginPath();
      ctx.arc(game._go.x, game._go.y, game._go.r, 0, U.TAU);
      ctx.fillStyle = C.goBg;
      ctx.fill();
      ctx.restore();
    }

    /* 力度条 + 40% 临界过顶刻度线 */
    var bar = { x: 288, y: panelY + 56, w: 32, h: b.panelH - 118 };
    game._bar = bar;
    ui.rr(ctx, bar.x, bar.y, bar.w, bar.h, 10);
    ctx.fillStyle = C.barTrack;
    ctx.fill();
    if (RICH) {
      ctx.strokeStyle = NEON ? C.ledGreen : C.panelText;
      ctx.lineWidth = NEON ? 2 : 3;
      ctx.stroke();
    }

    /* 临界刻度线 (crestPower = 0.4) */
    var cpY = Math.round(bar.y + bar.h - 4 - (bar.h - 8) * CFG.launcher.crestPower);
    game._barCrestY = cpY;
    ctx.save();
    ctx.strokeStyle = NEON ? 'rgba(0,229,255,0.55)' : (ARC ? 'rgba(107,68,9,0.45)' : 'rgba(58,58,58,0.28)');
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(bar.x + 2, cpY);
    ctx.lineTo(bar.x + bar.w - 2, cpY);
    ctx.stroke();
    ctx.setLineDash([]);
    /* 右侧小三角临界标记 */
    ctx.fillStyle = NEON ? C.ledGreen : (ARC ? C.red : C.dim);
    ctx.beginPath();
    ctx.moveTo(bar.x + bar.w + 3, cpY);
    ctx.lineTo(bar.x + bar.w + 10, cpY - 4.5);
    ctx.lineTo(bar.x + bar.w + 10, cpY + 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.textAlign = 'center';
    ui.font(ctx, 18, false);
    ctx.fillStyle = C.dim;
    ctx.fillText('力度', bar.x + bar.w / 2, bar.y - 16);

    ctx.textAlign = 'center';
    ui.font(ctx, 20);
    ctx.fillStyle = C.panelText;
    ctx.fillText('投入弹珠(选倍率)', TIER_CENTER, panelY + 40);
    ui.font(ctx, 16, false);
    ctx.fillStyle = C.dim;
    ctx.fillText('投入越多 · 倍率越高 · 亮灯越少', TIER_CENTER, panelY + 183);

    ctx.textAlign = 'center';
    ui.font(ctx, 11, false);
    ctx.fillStyle = C.finePrint;
    ctx.fillText('本游戏适合8周岁以上用户使用 · 弹珠只供游戏，严禁吞食', W / 2, panelY + 202);

    ui.font(ctx, 20, false);
    ctx.fillStyle = ARC ? C.panelText : C.dim;
    ctx.fillText('按住蓄力 · 松手弹珠', game._go.x, panelY + b.panelH - 20);

    game.bg = off;
    if (game.round > 0) cachePlunger(game, s);
  }

  /* 静止时只贴一张小图。沿用主画布的像素边界,避免开始拖动时跳半个像素。 */
  function cachePlunger(game, s) {
    var p = game.platform, lane = game.board.lane, rod = lane.plunger;
    var ox = game.view.offX * p.dpr, oy = game.view.offY * p.dpr;
    var x = Math.floor(ox + (lane.cx - 22) * s), y = Math.floor(oy + (rod.tipY - 8) * s);
    var w = Math.ceil(ox + (lane.cx + 22) * s) - x;
    var h = Math.ceil(oy + (rod.guideY + 6) * s) - y;
    try {
      var cvs = game._plungerRest ? game._plungerRest.cvs : p.createOffscreen(w, h);
      if (cvs.width !== w || cvs.height !== h) { cvs.width = w; cvs.height = h; }
      var ctx = cvs.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.setTransform(s, 0, 0, s, ox - x, oy - y);
      drawPlunger(ctx, lane, 0);
      game._plungerRest = { cvs: cvs, x: (x - ox) / s, y: (y - oy) / s, w: w / s, h: h / s };
    } catch (e) { game._plungerRest = null; }
  }

  /* 握把直接连着撞头,沿倍率键右侧下拉。压簧下端固定在操作台底部。 */
  function drawPlunger(ctx, lane, pull) {
    var rod = lane.plunger, tip = rod.tipY + pull, grip = rod.gripY + pull;
    var turns = 12, guide = rod.guideY, top = grip + 8, pitch = (guide - top) / turns;
    var rr = MG.ui.rr, i, y;
    ctx.save();
    ctx.translate(lane.cx, 0);
    ctx.lineCap = 'round';

    /* 顺着原发射道收口,不让操作台的横线从弹簧中间穿过。 */
    ctx.beginPath();
    ctx.moveTo(-22, rod.tipY);
    ctx.lineTo(22, rod.tipY);
    ctx.lineTo(22, guide - 7);
    ctx.quadraticCurveTo(22, guide + 6, 9, guide + 6);
    ctx.lineTo(-9, guide + 6);
    ctx.quadraticCurveTo(-22, guide + 6, -22, guide - 7);
    ctx.closePath();
    ctx.fillStyle = C.fieldBot;
    ctx.fill();
    ctx.fillStyle = C.laneSlot;
    ctx.fill();

    /* 托珠口留在原位,只让中间的撞头随握把滑动。 */
    ctx.fillStyle = C.dim;
    for (i = -1; i <= 1; i += 2) {
      rr(ctx, 16 * i - 5, rod.tipY - 6, 10, 5, 2.5);
      ctx.fill();
    }
    /* 同一根钢丝绕过中轴,背面用浅色。 */
    for (var side = 0; side < 2; side++) {
      if (side === 1) {
        ctx.globalAlpha = 0.6;
        ctx.fillStyle = C.dim;
        ctx.fillRect(-2.5, top, 5, guide - top);
      }
      var x = side ? 11 : -11;
      ctx.beginPath();
      for (i = 0; i < turns; i++) {
        y = top + (i + side * 0.5) * pitch;
        ctx.moveTo(x, y);
        ctx.bezierCurveTo(x, y + pitch * 0.16, -x, y + pitch * 0.34, -x, y + pitch / 2);
      }
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = C.panelText;
      ctx.globalAlpha = side ? 0.62 : 0.22;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = C.dim;
    rr(ctx, -14, guide - 2, 28, 5, 2.5);
    ctx.fill();
    ctx.fillStyle = C.selBg;
    rr(ctx, -9, tip, 18, 6, 3);
    ctx.fill();
    rr(ctx, -20, grip - 8, 40, 17, 8.5);
    ctx.fill();
    ctx.strokeStyle = C.selSub;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-9, grip + 0.5);
    ctx.lineTo(9, grip + 0.5);
    ctx.stroke();
    ctx.restore();
  }

  function renderPlay(game) {
    var ctx = game.ctx;
    var p = game.platform;
    var b = game.board;
    var W = game.view.W, H = game.view.H;
    var t = game.time;
    var ui = MG.ui;
    var tn = CFG.themeName;
    var ARC = tn === 'arcade';
    var NEON = tn === 'neon';
    var RICH = ARC || NEON;
    var isPlay = (game.state === 'play');
    var i;

    /* ---- 背板:LED 数值 + 暂停按钮 ---- */
    drawSeg(game, 'bank', game._ledBank, String(game.bank));
    drawSeg(game, 'tier', game._ledTier, '×' + game.tier().mult);

    /* 每日挑战:剩余发数是这一局唯一的结束条件,必须常驻可见。
     * 不占用两个数码管 —— 它们的底框和「弹珠库/倍率」标签是烘焙在背景里的,
     * 改内容会让标签与新含义对不上;这里挂在洞口带正上方靠右的空白处
     * (左边是弹道箭头,中间是钉子区,右下这块原本就空着)。 */
    if (game.mode === 'daily' && game.dailyShots >= 0 && game.state !== 'replay') {
      var shotsLeft = Math.max(0, game.dailyShots - game.launched);
      ctx.save();
      var chipW = 148, chipH = 32;
      var chipX = W - 21 - chipW - 24;
      /* 洞口带高约 46px(floorY-46 处是洞的上沿),牌子挂在其上方 20px,
       * 不压住最右侧几个洞的亮灯。 */
      var chipY = b.floorY - CFG.pockets.capOff - chipH - 20;
      ui.rr(ctx, chipX, chipY, chipW, chipH, chipH / 2);
      ctx.fillStyle = shotsLeft <= 3 ? 'rgba(232,53,46,0.94)' : 'rgba(40,36,30,0.8)';
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ui.font(ctx, 17);
      ctx.fillStyle = '#fff';
      ctx.fillText('剩 ' + shotsLeft + ' / ' + game.dailyShots + ' 发', chipX + chipW / 2, chipY + chipH / 2);
      ctx.restore();
    }
    ui.iconButton(game, 206, game.iconRowY, 24, 'pause', isPlay ? game._onPause : null);
    if (p.name === 'douyin') {
      ui.iconButton(game, 256, game.iconRowY, 24, 'sidebar', isPlay ? game._onSidebar : null);
    }

    /* 演示模式标识:右上角常驻小标签,提示本局不计入存档与排行 */
    if (game.runIsDemo) {
      ctx.save();
      ui.rr(ctx, W - 172, game.iconRowY - 15, 140, 30, 15);
      ctx.fillStyle = 'rgba(60,160,96,0.92)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(150,255,190,0.95)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ui.font(ctx, 15, true);
      ctx.fillText('演示 · 不计分', W - 102, game.iconRowY);
      ctx.restore();
    }

    /* 连中灯牌提示
     * 连中达到奖励阈值(默认 3)后,灯牌变成金色并显示「+2/发」,
     * 让玩家知道当前每次中奖都在多拿珠子 —— 否则奖励是隐形的,感觉不到。 */
    if (game.streak >= 2) {
      var sCfg2 = CFG.streak || {};
      var sMin2 = sCfg2.minStreak || 3;
      var sOn = game.streak >= sMin2;
      ctx.save();
      var bw2 = sOn ? 168 : 118;
      ui.rr(ctx, 359 - bw2 / 2, 164, bw2, 28, 14);
      ctx.fillStyle = sOn
        ? 'rgba(255,190,60,0.26)'
        : (NEON ? 'rgba(0,229,255,0.22)' : 'rgba(232,53,46,0.16)');
      ctx.fill();
      ctx.strokeStyle = sOn ? '#ffb400' : C.ledRed;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ui.font(ctx, 15);
      ctx.fillStyle = sOn ? '#c98a00' : C.ledRed;
      ctx.fillText(sOn
        ? '🔥 ' + game.streak + '连中 · 每发+' + (sCfg2.bonusBalls || 2)
        : '🔥 ' + game.streak + '连中', 359, 179);
      ctx.restore();
    }

    /* ---- 弹道箭头 ---- */
    var gap = 90;
    var showRod = isPlay || game.state === 'pause';
    var anim = (t * 170) % gap;
    ctx.fillStyle = C.laneArrow;
    for (i = 0; i < 5; i++) {
      var ay = b.lane.floorY - 60 - i * gap + anim;
      if (ay < b.lane.top + 30 || ay > b.lane.floorY - 20) continue;
      if (showRod && ay > b.lane.spawn.y - CFG.ballR - 14) continue;
      ctx.beginPath();
      ctx.moveTo(b.lane.cx - 9, ay + 11);
      ctx.lineTo(b.lane.cx, ay - 9);
      ctx.lineTo(b.lane.cx + 9, ay + 11);
      ctx.closePath();
      ctx.fill();
    }

    /* ---- 边框 LED 追逐灯(复古与霓虹主题;连中时加速追逐) ---- */
    if (RICH) {
      var bl = b.borderLeds;
      var streakBoost = (game.streak >= 2) ? 18 : 7;
      var tailLen = (game.streak >= 2) ? 5 : 3;
      var head = Math.floor(t * streakBoost) % bl.length;
      for (var k = 0; k < tailLen; k++) {
        var idx = (head + k) % bl.length;
        var bd = bl[idx];
        var col = bd.color === 'red' ? C.ledRed : C.ledGreen;
        var a0 = 0.92 - k * (0.75 / tailLen);
        ui.drawGlow(ctx, bd.x, bd.y, 14, 14, col, a0 * 0.85, p);
        ctx.save();
        ctx.globalAlpha = a0;
        ctx.beginPath();
        ctx.arc(bd.x, bd.y, 5.5, 0, U.TAU);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.restore();
      }
    }

    if (showRod) {
      var rest = game._plungerRest, pull = game.plungerOffset();
      if (rest && pull === 0) ctx.drawImage(rest.cvs, rest.x, rest.y, rest.w, rest.h);
      else drawPlunger(ctx, b.lane, pull);
    }

    /* ---- 拉杆闪亮(发射瞬间) ---- */
    if (game.launcherPulse > 0) {
      ctx.save();
      ctx.globalAlpha = game.launcherPulse * 0.55;
      ctx.beginPath();
      ctx.arc(b.lane.cx, b.lane.plunger.tipY, 19, 0, U.TAU);
      ctx.fillStyle = C.pulseColor;
      ctx.fill();
      ctx.restore();
    }

    /* ---- 钉子动态层 ---- */
    for (i = 0; i < b.pegs.length; i++) {
      var pg = b.pegs[i];
      if (RICH && pg.led) {
        var lc = pg.led === 'red' ? C.ledRed : C.ledGreen;
        var pulse = 0.5 + 0.5 * Math.sin(t * 2.2 + i * 1.7);
        ui.drawGlow(ctx, pg.x, pg.y, pg.r + 8 + pulse * 4, pg.r + 8 + pulse * 4, lc, 0.55 + pulse * 0.35, p);
        ctx.beginPath();
        ctx.arc(pg.x, pg.y, pg.r, 0, U.TAU);
        ctx.fillStyle = lc;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(pg.x - pg.r * 0.3, pg.y - pg.r * 0.3, pg.r * 0.3, 0, U.TAU);
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.fill();
      }
      if (pg.flash > 0) {
        ctx.globalAlpha = pg.flash * 0.9;
        ctx.fillStyle = C.pegFlash;
        ctx.beginPath();
        ctx.arc(pg.x, pg.y, pg.r + 3, 0, U.TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    /* ---- 大弹柱 ---- */
    for (i = 0; i < b.bumpers.length; i++) {
      var bp = b.bumpers[i];
      var r = bp.r + bp.pulse * 5;
      if (ARC) {
        var bg2 = ctx.createRadialGradient(bp.x - r * 0.3, bp.y - r * 0.3, 2, bp.x, bp.y, r);
        bg2.addColorStop(0, 'rgba(255,255,255,0.95)');
        bg2.addColorStop(0.6, 'rgba(235,225,200,0.9)');
        bg2.addColorStop(1, 'rgba(180,150,95,0.9)');
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, r, 0, U.TAU);
        ctx.fillStyle = bg2;
        ctx.fill();
        ctx.strokeStyle = C.bumperRing;
        ctx.lineWidth = 3;
        ctx.stroke();
      } else if (NEON) {
        ui.drawGlow(ctx, bp.x, bp.y, r + 10, r + 10, C.ledGreen, 0.38 + bp.pulse * 0.4, p);
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, r, 0, U.TAU);
        ctx.fillStyle = '#202442';
        ctx.fill();
        ctx.strokeStyle = C.ledGreen;
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, r * 0.48, 0, U.TAU);
        ctx.strokeStyle = C.ledRed;
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(bp.x + 1.5, bp.y + 2.5, r, 0, U.TAU);
        ctx.fillStyle = 'rgba(0,0,0,0.08)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, r, 0, U.TAU);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = C.bumperRing;
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, r * 0.55, 0, U.TAU);
        ctx.strokeStyle = 'rgba(0,0,0,0.08)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    /* ---- 亮灯洞(动态辉光精灵) ---- */
    var holeRx = b.pw * 0.5 - 6;
    for (i = 0; i < b.holes.length; i++) {
      var hk = b.holes[i];
      if (hk.lit) {
        var pulse2 = 0.5 + 0.5 * Math.sin(t * 3.4 + i);
        ui.drawGlow(ctx, hk.cx, b.holeY, holeRx + 14 + pulse2 * 6, 26 + pulse2 * 5, C.holeLit, 0.7 + pulse2 * 0.25, p);
        ctx.beginPath();
        ctx.ellipse(hk.cx, b.holeY, holeRx, 14, 0, 0, U.TAU);
        ctx.fillStyle = C.holeLit;
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(hk.cx, b.holeY, holeRx * 0.45, 5.5, 0, 0, U.TAU);
        ctx.fillStyle = '#ffd9c9';
        ctx.fill();
      }
      if (hk.flash > 0) {
        ctx.globalAlpha = hk.flash * 0.85;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(hk.cx, b.holeY, holeRx, 14, 0, 0, U.TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    /* ---- 玻璃弹珠 ---- */
    var tints = C.marbleTints;
    var balls = game.world.balls;
    if (showRod && !balls.length && game.bank >= game.tier().cost &&
        (game.dailyShots < 0 || game.launched < game.dailyShots)) {
      var ready = game.loadedBall();
      ui.drawMarble(ctx, ready.x, ready.y, ready.r, ready.style ? ready.style.color : tints[ready.skin], game, ready.spin, ready.style);
    }
    for (i = 0; i < balls.length; i++) {
      var m = balls[i];
      if (m.dead) continue;
      var style = m.style || (MG.collection ? MG.collection.getBallAppearance(m.skin, tints) : null);
      var tintC = style ? style.color : tints[m.skin % tints.length];
      for (var k2 = 0; k2 < m.trail.length; k2++) {
        var tr = m.trail[k2];
        var a = (k2 + 1) / m.trail.length;
        ctx.globalAlpha = a * 0.16;
        ctx.fillStyle = tintC;
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, m.r * (0.3 + 0.5 * a), 0, U.TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ui.drawMarble(ctx, m.x, m.y, m.r, tintC, game, m.spin || 0, style);
    }

    /* ---- 特效 ---- */
    if (MG.fx.hasActive(game.fx)) {
      ctx.save();
      ui.rr(ctx, 2, 2, W - 4, H - 4, 34);
      ctx.clip();
      MG.fx.render(ctx, game.fx);
      ctx.restore();
    }

    /* ---- 操作台动态:档位按钮 / GO / 力度条 / 托盘 ---- */
    /* 两行倍率键左右对齐,按钮和触摸范围使用同一组坐标。 */
    var ch = 50, gap2 = 8, cols = 3;
    var cx0 = TIER_CENTER - TIER_WIDTH / 2, cy0 = H - b.panelH + 60;
    /* 按钮按注册逆序命中。先垫一层覆盖整组,空隙和灰色档位不触发轻弹。 */
    if (isPlay) {
      var rows = Math.ceil(CFG.tiers.length / cols);
      game.frameButtons.push({ x: cx0, y: cy0, w: TIER_WIDTH, h: rows * (ch + gap2) - gap2, cb: ignoreTierTap });
    }
    for (i = 0; i < CFG.tiers.length; i++) {
      var tp = CFG.tiers[i];
      var row = Math.floor(i / cols), count = Math.min(cols, CFG.tiers.length - row * cols);
      var cw = (TIER_WIDTH - gap2 * (count - 1)) / count;
      var cx = cx0 + (i % cols) * (cw + gap2);
      var cy = cy0 + row * (ch + gap2);
      var disabled = tp.cost > game.bank;
      var selected = !disabled && (i === game.selIdx);
      ui.rr(ctx, cx, cy, cw, ch, 14);
      if (selected) {
        ctx.fillStyle = C.selBg;
        ctx.fill();
      } else if (disabled) {
        ctx.fillStyle = C.pillDis;
        ctx.fill();
      } else {
        ctx.fillStyle = C.pillBg;
        ctx.fill();
      }
      ctx.strokeStyle = selected ? C.selBg : C.pillLine;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ui.font(ctx, 17, false);
      ctx.fillStyle = selected ? C.selSub : (disabled ? C.pillDisText : C.dim);
      ctx.fillText(tp.cost + '颗', cx + cw / 2 - 21, cy + ch / 2 + 1);
      ui.font(ctx, 26);
      ctx.fillStyle = selected ? '#ffffff' : (disabled ? C.pillDisText : C.pillText);
      ctx.fillText('×' + tp.mult, cx + cw / 2 + 17, cy + ch / 2 + 1);
      if (isPlay && !disabled) {
        game.frameButtons.push({ x: cx, y: cy, w: cw, h: ch, cb: game._tierCbs[i] });
      }
    }

    var power = game.charging ? game.chargePower() : 0;
    /* 消除坐标换算的浮点尾差。下拉时配色、亮线与读数一致,填充高度仍连续变化。 */
    var percent = game.charging && game._dragPower != null ? Math.floor(power * 100 + 1e-8) : null;
    var level = percent == null ? power : percent / 100;
    var pc = level < CFG.launcher.crestPower ? C.pow1 : (level < 0.8 ? C.pow2 : C.pow3);
    var bar = game._bar;

    if (power > 0.01) {
      var fh = (bar.h - 8) * power;
      ui.rr(ctx, bar.x + 4, bar.y + bar.h - 4 - fh, bar.w - 8, fh, 7);
      ctx.fillStyle = pc;
      ctx.fill();
    }
    /* 蓄力越过 40% 临界线时亮起提示线 */
    if (game.charging && game._barCrestY) {
      var over = level >= CFG.launcher.crestPower;
      ctx.save();
      ctx.strokeStyle = over ? C.ledGreen : 'rgba(255,255,255,0.45)';
      ctx.lineWidth = over ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(bar.x + 2, game._barCrestY);
      ctx.lineTo(bar.x + bar.w - 2, game._barCrestY);
      ctx.stroke();
      if (over) {
        ctx.fillStyle = C.ledGreen;
        ctx.beginPath();
        ctx.moveTo(bar.x + bar.w + 3, game._barCrestY);
        ctx.lineTo(bar.x + bar.w + 11, game._barCrestY - 5);
        ctx.lineTo(bar.x + bar.w + 11, game._barCrestY + 5);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    /* 读数固定在临界线稍上方,浅色和深色填充上都能看清。 */
    if (percent != null) {
      var label = percent + '%';
      var pctX = bar.x + bar.w / 2, pctY = bar.y + bar.h / 2 - 8;
      ctx.save();
      ui.font(ctx, 20);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = C.pillBg;
      ctx.strokeText(label, pctX, pctY);
      ctx.fillStyle = C.panelText;
      ctx.fillText(label, pctX, pctY);
      ctx.restore();
    }

    var go = game._go;
    var pressed = game.charging;
    ctx.beginPath();
    ctx.arc(go.x, go.y, pressed ? go.r - 3 : go.r, 0, U.TAU);
    if (ARC) {
      var gg = ctx.createRadialGradient(go.x - 12, go.y - 14, 6, go.x, go.y, go.r);
      gg.addColorStop(0, pressed ? '#ff8f7a' : '#ff6a52');
      gg.addColorStop(1, pressed ? C.goPress : C.goBg);
      ctx.fillStyle = gg;
      ctx.fill();
      ctx.strokeStyle = C.goRing;
      ctx.lineWidth = 3;
      ctx.stroke();
    } else {
      ctx.fillStyle = pressed ? C.goPress : C.goBg;
      ctx.fill();
      if (NEON && C.goRing) {
        ctx.strokeStyle = C.goRing;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    }
    ui.font(ctx, 30);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('GO', go.x, go.y + 1);

    if (game.charging) {
      ctx.beginPath();
      ctx.arc(go.x, go.y, go.r + 10, -Math.PI / 2, -Math.PI / 2 + power * U.TAU * 0.83);
      ctx.strokeStyle = pc;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.lineCap = 'butt';
    }
    if (game.launcherPulse > 0) {
      ctx.beginPath();
      ctx.arc(go.x, go.y, go.r + 10 + game.launcherPulse * 14, 0, U.TAU);
      ctx.strokeStyle = C.pulseRing + (0.45 * game.launcherPulse) + ')';
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    /* 弹珠库托盘点位(走离屏弹珠精灵缓存,展示当前装备外观) */
    var n2 = Math.min(game.bank, 6);
    for (i = 0; i < n2; i++) {
      var tx = 50 + (i % 3) * 34;
      var ty = H - b.panelH + 86 + Math.floor(i / 3) * 36;
      var trayStyle = MG.collection ? MG.collection.getBallAppearance(i, tints) : null;
      var trayColor = trayStyle ? trayStyle.color : tints[i % tints.length];
      ui.drawMarble(ctx, tx, ty, 12, trayColor, game, null, trayStyle);
    }
    if (game.bank > 6) {
      ui.font(ctx, 22);
      ctx.textAlign = 'left';
      ctx.fillStyle = C.panelText;
      ctx.fillText('×' + game.bank, 50, H - b.panelH + 168);
    }
  }

  function drawSeg(game, slotKey, rect, text) {
    var ctx = game.ctx;
    var p = game.platform;
    var s = game.view.scale * p.dpr;
    var entry = game._segSprites[slotKey];
    var sig = text + '|' + game.theme + '|' + Math.round(s * 100);
    if ((!entry || entry.sig !== sig) && p.createOffscreen) {
      try {
        var pw = Math.max(8, Math.ceil(rect.w * s));
        var ph = Math.max(8, Math.ceil(rect.h * s));
        var cvs = entry ? entry.cvs : p.createOffscreen(pw, ph);
        if (cvs.width !== pw || cvs.height !== ph) { cvs.width = pw; cvs.height = ph; }
        var sctx = cvs.getContext('2d');
        sctx.setTransform(1, 0, 0, 1, 0, 0);
        sctx.clearRect(0, 0, pw, ph);
        sctx.setTransform(s, 0, 0, s, 0, 0);
        sctx.textAlign = 'center';
        sctx.textBaseline = 'middle';
        MG.ui.segFont(sctx, rect.w > 180 ? 52 : 46);
        sctx.shadowColor = C.segRed;
        sctx.shadowBlur = 16;
        sctx.fillStyle = C.segRed;
        sctx.fillText(text, rect.w / 2, rect.h * 0.62);
        entry = { cvs: cvs, sig: sig, w: pw / s, h: ph / s };
        game._segSprites[slotKey] = entry;
      } catch (e) { entry = null; }
    }
    if (entry) {
      ctx.drawImage(entry.cvs, rect.x, rect.y, entry.w, entry.h);
      return;
    }
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.translate(rect.x + rect.w / 2, rect.y + rect.h * 0.62);
    MG.ui.segFont(ctx, rect.w > 180 ? 52 : 46);
    ctx.fillStyle = C.segRed;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  MG.renderer = {
    buildBg: buildBg,
    renderPlay: renderPlay,
    drawSeg: drawSeg
  };
})(typeof GameGlobal !== 'undefined' ? GameGlobal : (typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this)));
