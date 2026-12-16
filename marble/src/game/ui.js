/* 弹弹弹珠吧 - UI 绘制与界面 (命名空间: MG.ui)
 * 界面层支持极简风与复古街机双主题;弹珠与发光光晕采用离屏精灵缓存,消除每帧渐变与高斯模糊开销。
 */
(function (root) {
  'use strict';
  var MG = root.MG || (root.MG = {});
  var CFG = MG.config;
  var U = MG.util;
  var C = CFG.colors;

  /* 极简 UI 配色 */
  var INK = '#3a3a3a';
  var SUB = '#9a9a9a';
  var BODY = '#6a6a6a';
  var ACCENT = '#e8553f';
  var HAIR = 'rgba(0,0,0,0.07)';

  var _marbleCache = {};
  var _marbleCacheCount = 0;
  var _glowCache = {};

  /* 白卡片:柔和分层投影(免实时大半径 shadowBlur) */
  function card(ctx, x, y, w, h, r) {
    ctx.fillStyle = 'rgba(40,35,25,0.06)';
    rr(ctx, x - 3, y + 6, w + 6, h + 8, r + 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(40,35,25,0.09)';
    rr(ctx, x - 1, y + 3, w + 2, h + 3, r + 1);
    ctx.fill();
    rr(ctx, x, y, w, h, r);
    ctx.fillStyle = 'rgba(255,255,255,0.97)';
    ctx.fill();
    rr(ctx, x, y, w, h, r);
    ctx.strokeStyle = HAIR;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  /* ---------- 基础绘制工具 ---------- */

  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function font(ctx, size, bold) {
    ctx.font = (bold === false ? '' : 'bold ') + Math.round(size) + 'px sans-serif';
  }

  function segFont(ctx, size) {
    ctx.font = 'bold ' + Math.round(size) + 'px "Courier New", monospace';
  }

  function rgba(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  /* 半透明白:版本号画在深色机台上用 */
  var SUB_ON_DARK = 'rgba(255,255,255,0.45)';

  /* 版本号角标。
   *
   * 为什么必须有:之前修排行榜,改了好几轮"确实修好了"的代码,但玩家看到的
   * 还是老样子 —— 因为没有任何办法确认手机上跑的到底是哪个包。一旦版本号
   * 可见,"这是新版还是旧版"就从"猜"变成"看一眼"。
   *
   * CFG.VERSION 在构建时被 tools/build-minigames.js 重写为上传版本,
   * 所以真机上显示的一定是那个包自己的版本。 */
  function versionTag(ctx, cx, y, color) {
    var v = MG.config.VERSION || 'dev';
    var b = MG.config.BUILD_AT || '';
    var txt = b ? ('v' + v + ' · ' + b) : ('v' + v);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '18px sans-serif';
    ctx.fillStyle = color || 'rgba(0,0,0,0.3)';
    ctx.fillText(txt, cx, y);
    ctx.restore();
  }

  /* 预渲染径向辉光贴图(替代移动端极慢的逐帧 ctx.shadowBlur) */
  function drawGlow(ctx, x, y, rx, ry, hexColor, alpha, platform) {
    if (alpha <= 0.01) return;
    var sp = _glowCache[hexColor];
    if (!sp && platform && platform.createOffscreen) {
      try {
        var sz = 64;
        var cvs = platform.createOffscreen(sz, sz);
        var gctx = cvs.getContext('2d');
        var g = gctx.createRadialGradient(sz / 2, sz / 2, 2, sz / 2, sz / 2, sz / 2);
        g.addColorStop(0, rgba(hexColor, 0.9));
        g.addColorStop(0.45, rgba(hexColor, 0.38));
        g.addColorStop(1, rgba(hexColor, 0));
        gctx.fillStyle = g;
        gctx.fillRect(0, 0, sz, sz);
        sp = cvs;
        _glowCache[hexColor] = sp;
      } catch (e) { sp = null; }
    }
    ctx.save();
    ctx.globalAlpha = alpha;
    if (sp) {
      ctx.drawImage(sp, x - rx, y - ry, rx * 2, ry * 2);
    } else {
      ctx.fillStyle = hexColor;
      ctx.beginPath();
      ctx.ellipse(x, y, rx * 0.7, ry * 0.7, 0, 0, U.TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  /* 弹珠内部纹路(可独立旋转,供滚动动画使用;也可被 drawMarbleRaw 直接调用) */
  function drawMarblePattern(ctx, x, y, r, color, style) {
    var pat = (style && style.pattern) || 'classic';
    var acc = (style && style.accent) || '#ffffff';
    if (pat === 'cateye') {
      ctx.beginPath();
      ctx.ellipse(x, y, r * 0.24, r * 0.7, -0.45, 0, U.TAU);
      ctx.fillStyle = rgba(acc, 0.85);
      ctx.fill();
    } else if (pat === 'swirl') {
      ctx.strokeStyle = rgba(acc, 0.85);
      ctx.lineWidth = Math.max(1.8, r * 0.18);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(x - r * 0.14, y - r * 0.05, r * 0.42, -0.8, 1.4);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + r * 0.16, y + r * 0.1, r * 0.36, 2.2, 4.4);
      ctx.stroke();
    } else if (pat === 'sparkle') {
      ctx.fillStyle = acc;
      var pts = [[-0.25, 0.18, 0.12], [0.22, -0.15, 0.1], [0.05, 0.32, 0.09]];
      for (var si = 0; si < pts.length; si++) {
        ctx.beginPath();
        ctx.arc(x + r * pts[si][0], y + r * pts[si][1], Math.max(1.2, r * pts[si][2]), 0, U.TAU);
        ctx.fill();
      }
    } else if (pat === 'ceramic') {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.6, r * 0.16);
      ctx.beginPath();
      ctx.arc(x, y, r * 0.56, 0.2, Math.PI * 1.45);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x + r * 0.22, y - r * 0.2, Math.max(1.5, r * 0.12), 0, U.TAU);
      ctx.fill();
    } else if (pat === 'prism') {
      ctx.fillStyle = 'rgba(255,255,255,0.42)';
      ctx.beginPath();
      ctx.moveTo(x - r * 0.45, y);
      ctx.lineTo(x, y - r * 0.55);
      ctx.lineTo(x + r * 0.45, y);
      ctx.lineTo(x, y + r * 0.45);
      ctx.closePath();
      ctx.fill();
    } else if (pat === 'metallic') {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.65, -2.5, -0.5);
      ctx.stroke();
    } else {
      /* classic:中心实心色块,滚动时可见位移 */
      ctx.beginPath();
      ctx.arc(x + r * 0.12, y + r * 0.14, r * 0.4, 0, U.TAU);
      ctx.fillStyle = rgba(color, 0.72);
      ctx.fill();
    }
  }

  /* 原始矢量弹珠绘制(支持猫眼/流光/星尘/青花瓷/金属/幻彩纹路)
   * withPattern=false 时只画球体与高光(不含内部纹路),供滚动时"球皮固定、纹路旋转"分层使用 */
  /* 原始矢量弹珠绘制
   * layer 参数决定烘焙哪些部件,避免分层绘制时重复叠画:
   *   'full'  整球(默认):底影 + 球皮 + 内芯 + 描边 + 暗角 + 高光
   *   'shell' 仅底影 + 球皮 + 内芯(动态球用:外圈与高光由 gloss 层补)
   *   'gloss' 仅描边 + 暗角 + 主副高光(与颜色无关,可按半径共享缓存)
   */
  function drawMarbleRaw(ctx, x, y, r, color, style, layer) {
    var pat = (style && style.pattern) || 'classic';
    var acc = (style && style.accent) || '#ffffff';
    var L = layer || 'full';
    var wantBody = (L === 'full' || L === 'shell');
    var wantGloss = (L === 'full' || L === 'gloss');
    ctx.save();

    if (wantBody) {
      ctx.beginPath();
      ctx.ellipse(x + 2, y + 3.5, r * 0.98, r * 0.82, 0, 0, U.TAU);
      ctx.fillStyle = 'rgba(96,58,14,0.25)';
      ctx.fill();

      var g = ctx.createRadialGradient(x - r * 0.32, y - r * 0.38, r * 0.08, x, y, r);
      if (pat === 'metallic') {
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.35, '#dce4ec');
        g.addColorStop(0.78, color);
        g.addColorStop(1, '#4f5a66');
      } else if (pat === 'ceramic') {
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.55, '#f4f7fc');
        g.addColorStop(0.9, '#dce5f5');
        g.addColorStop(1, '#bccbe3');
      } else if (pat === 'prism') {
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.4, rgba(color, 0.94));
        g.addColorStop(0.84, rgba(acc, 0.9));
        g.addColorStop(1, 'rgba(255,255,255,0.8)');
      } else {
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.42, rgba(color, 0.96));
        g.addColorStop(0.85, rgba(color, 0.9));
        g.addColorStop(1, 'rgba(255,255,255,0.75)');
      }
      ctx.beginPath();
      ctx.arc(x, y, r, 0, U.TAU);
      ctx.fillStyle = g;
      ctx.fill();

      /* 静态整球才把内芯烘进来;动态球的纹路每帧旋转重画 */
      if (L === 'full') drawMarblePattern(ctx, x, y, r, color, style);
    }

    if (wantGloss) {
      ctx.strokeStyle = pat === 'metallic' ? 'rgba(60,72,86,0.72)' : 'rgba(112,74,26,0.6)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, U.TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x - r * 0.36, y - r * 0.42, r * 0.24, 0, U.TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x + r * 0.3, y + r * 0.42, r * 0.1, 0, U.TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, U.TAU);
      var rim = ctx.createRadialGradient(x, y, r * 0.72, x, y, r);
      rim.addColorStop(0, 'rgba(0,0,0,0)');
      rim.addColorStop(1, 'rgba(60,38,10,0.16)');
      ctx.fillStyle = rim;
      ctx.fill();
    }
    ctx.restore();
  }

  /* 玻璃弹珠绘制
   * 两条路径,按是否需要滚动区分:
   *
   * 【静态快路径】spin == null(托盘、图鉴页等不动弹珠)
   *   整球(底影+球皮+内芯+描边+暗角+高光)烘成一张精灵,每帧 1 次 drawImage 返回。
   *   零 clip、零渐变、零路径——静态球开销归零。
   *
   * 【动态三层路径】spin 为数值(场内运动弹珠、菜单装饰球)
   *   1. shell 精灵:底影 + 球体径向渐变(按颜色/图案缓存)
   *   2. 内芯:save + translate + rotate(spin) + drawMarblePattern
   *      7 种纹路最大外径 0.70r,留 30% 裕度,故不需要 arc+clip
   *      (移动端圆形裁剪开销显著,这是省下的主要部分)
   *   3. gloss 精灵:描边 + 暗角 + 主副高光,与颜色无关,按半径共享缓存
   *      高光固定不转 = 光源方向不变,这是玻璃球滚动的关键观感
   *
   * 无离屏画布时退回 drawMarbleRaw 单次绘制,纹路按 spin 就地旋转。 */
  function marbleSprite(game, r, color, style, layer) {
    var plat = game && game.platform;
    if (!plat || !plat.createOffscreen) return null;
    var pat = (style && style.pattern) || 'classic';
    var acc = (style && style.accent) || '#ffffff';
    var s = game.view.scale * plat.dpr;
    var sizeKey = Math.round(r * 10) + '|' + Math.round(s * 100);
    /* gloss 层与颜色无关,按半径共享;shell/full 需带上颜色与图案 */
    var key = layer === 'gloss'
      ? ('G|' + sizeKey + (pat === 'metallic' ? '|m' : ''))
      : (layer + '|' + color + '|' + pat + '|' + acc + '|' + sizeKey);
    var sp = _marbleCache[key];
    if (sp) return sp;
    try {
      if (_marbleCacheCount > 64) { _marbleCache = {}; _marbleCacheCount = 0; }
      var pad = 6;
      var lw = r * 2 + pad * 2;
      var pw = Math.max(8, Math.ceil(lw * s));
      var ph = Math.max(8, Math.ceil(lw * s));
      var cvs = plat.createOffscreen(pw, ph);
      var sctx = cvs.getContext('2d');
      sctx.setTransform(s, 0, 0, s, 0, 0);
      drawMarbleRaw(sctx, r + pad, r + pad, r, color, style, layer);
      sp = { cvs: cvs, ox: r + pad, oy: r + pad, w: pw / s, h: ph / s };
      _marbleCache[key] = sp;
      _marbleCacheCount++;
      return sp;
    } catch (e) { return null; }
  }

  function drawMarble(ctx, x, y, r, color, game, spin, style) {
    /* ---- 静态快路径 ---- */
    /* 判据用 spin == null 而非 spin === 0:运动球的 spin 对整圈取模后可能恰好
       落到 0,若同时按 0 判定,该帧会跳回未旋转的整球精灵,出现可见闪烁。 */
    if (spin == null) {
      var full = marbleSprite(game, r, color, style, 'full');
      if (full) {
        ctx.drawImage(full.cvs, x - full.ox, y - full.oy, full.w, full.h);
      } else {
        drawMarbleRaw(ctx, x, y, r, color, style, 'full');
      }
      return;
    }

    /* ---- 动态三层路径 ---- */
    var shell = marbleSprite(game, r, color, style, 'shell');
    if (!shell) {
      /* 无离屏能力:单次绘制,纹路就地旋转(几何不越界,无需裁剪) */
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(spin);
      ctx.translate(-x, -y);
      drawMarbleRaw(ctx, x, y, r, color, style, 'full');
      ctx.restore();
      return;
    }
    ctx.drawImage(shell.cvs, x - shell.ox, y - shell.oy, shell.w, shell.h);

    /* 内芯:纹路最大外径 0.70r,不会越界,省掉 clip */
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(spin);
    drawMarblePattern(ctx, 0, 0, r, color, style);
    ctx.restore();

    /* 高光与暗角:整层贴图(缓存共享) */
    var gloss = marbleSprite(game, r, color, style, 'gloss');
    if (gloss) {
      ctx.drawImage(gloss.cvs, x - gloss.ox, y - gloss.oy, gloss.w, gloss.h);
    }
  }

  /* 五角星贴纸 */
  function drawStarSticker(ctx, x, y, R, rot, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var ang = (rot || 0) + i * Math.PI / 5 - Math.PI / 2;
      var rad = (i % 2 === 0) ? R : R * 0.45;
      var px = x + Math.cos(ang) * rad;
      var py = y + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = C.star;
    ctx.fill();
    ctx.restore();
  }

  /* 小狗头(致敬吉童机) */
  function drawPuppy(ctx, x, y, r) {
    ctx.save();
    ctx.fillStyle = '#a4622a';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.78, y - r * 0.1, r * 0.34, r * 0.55, -0.35, 0, U.TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x + r * 0.78, y - r * 0.1, r * 0.34, r * 0.55, 0.35, 0, U.TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, U.TAU);
    ctx.fillStyle = '#fdf9f2';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x + r * 0.34, y - r * 0.18, r * 0.4, r * 0.42, 0.2, 0, U.TAU);
    ctx.fillStyle = '#b9743a';
    ctx.fill();
    ctx.fillStyle = '#2b1c10';
    ctx.beginPath();
    ctx.arc(x - r * 0.3, y - r * 0.08, r * 0.1, 0, U.TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + r * 0.3, y - r * 0.08, r * 0.1, 0, U.TAU);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x - r * 0.27, y - r * 0.12, r * 0.035, 0, U.TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + r * 0.33, y - r * 0.12, r * 0.035, 0, U.TAU);
    ctx.fill();
    ctx.fillStyle = '#3a2414';
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.2, r * 0.13, r * 0.09, 0, 0, U.TAU);
    ctx.fill();
    ctx.strokeStyle = '#3a2414';
    ctx.lineWidth = Math.max(1.5, r * 0.05);
    ctx.beginPath();
    ctx.arc(x - r * 0.12, y + r * 0.3, r * 0.12, 0.2, Math.PI - 0.4);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + r * 0.12, y + r * 0.3, r * 0.12, 0.4, Math.PI - 0.2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,130,140,0.5)';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.5, y + r * 0.26, r * 0.13, r * 0.08, 0, 0, U.TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x + r * 0.5, y + r * 0.26, r * 0.13, r * 0.08, 0, 0, U.TAU);
    ctx.fill();
    ctx.fillStyle = '#e8352e';
    ctx.beginPath();
    ctx.moveTo(x - r * 0.15, y - r * 0.92);
    ctx.lineTo(x - r * 0.5, y - r * 1.15);
    ctx.lineTo(x - r * 0.42, y - r * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - r * 0.15, y - r * 0.92);
    ctx.lineTo(x + r * 0.22, y - r * 1.12);
    ctx.lineTo(x + r * 0.08, y - r * 0.68);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x - r * 0.12, y - r * 0.9, r * 0.09, 0, U.TAU);
    ctx.fill();
    ctx.restore();
  }

  /* ---------- 按钮 ---------- */

  function button(game, x, y, w, h, label, cb, opts) {
    opts = opts || {};
    var ctx = game.ctx;
    var primary = !!opts.primary;
    var arcade = CFG.themeName === 'arcade';
    if (primary) {
      if (arcade) {
        ctx.fillStyle = 'rgba(120,60,10,0.28)';
        rr(ctx, x, y + 4, w, h, h / 2);
        ctx.fill();
        var grad = ctx.createLinearGradient(x, y, x, y + h);
        grad.addColorStop(0, '#ff7a5c');
        grad.addColorStop(1, '#e8352e');
        rr(ctx, x, y, w, h, h / 2);
        ctx.fillStyle = grad;
        ctx.fill();
        rr(ctx, x, y, w, h, h / 2);
        ctx.strokeStyle = '#ffd0b3';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(40,35,25,0.16)';
        rr(ctx, x, y + 5, w, h, h / 2);
        ctx.fill();
        rr(ctx, x, y, w, h, h / 2);
        ctx.fillStyle = INK;
        ctx.fill();
      }
      ctx.fillStyle = '#ffffff';
    } else if (arcade) {
      rr(ctx, x, y, w, h, h / 2);
      ctx.fillStyle = C.cream;
      ctx.fill();
      rr(ctx, x, y, w, h, h / 2);
      ctx.strokeStyle = '#e8b45a';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = '#7a4a1f';
    } else {
      rr(ctx, x, y, w, h, h / 2);
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fill();
      rr(ctx, x, y, w, h, h / 2);
      ctx.strokeStyle = HAIR;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = INK;
    }
    font(ctx, opts.size || 30, opts.bold !== false);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 + 1);
    if (cb) game.frameButtons.push({ x: x, y: y, w: w, h: h, cb: cb });
  }

  /* 圆形小图标按钮:磨砂白圆 + 细图标 */
  function iconButton(game, cx, cy, r, kind, cb) {
    var ctx = game.ctx;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, U.TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fill();
    ctx.strokeStyle = HAIR;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    var ic = 'rgba(58,58,58,0.85)';
    var dim = 'rgba(58,58,58,0.32)';
    if (kind === 'pause') {
      ctx.fillStyle = ic;
      rr(ctx, cx - r * 0.35, cy - r * 0.38, r * 0.24, r * 0.76, 2);
      ctx.fill();
      rr(ctx, cx + r * 0.11, cy - r * 0.38, r * 0.24, r * 0.76, 2);
      ctx.fill();
    } else if (kind === 'music') {
      var mc = game.muted ? dim : ic;
      ctx.fillStyle = mc;
      ctx.strokeStyle = mc;
      ctx.lineWidth = Math.max(1.5, r * 0.14);
      ctx.beginPath();
      ctx.ellipse(cx - r * 0.16, cy + r * 0.3, r * 0.22, r * 0.15, -0.25, 0, U.TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx + r * 0.04, cy + r * 0.26);
      ctx.lineTo(cx + r * 0.04, cy - r * 0.44);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + r * 0.04, cy - r * 0.44);
      ctx.quadraticCurveTo(cx + r * 0.44, cy - r * 0.34, cx + r * 0.42, cy - r * 0.06);
      ctx.stroke();
    } else if (kind === 'sidebar') {
      ctx.strokeStyle = ic;
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.32, cy - r * 0.52);
      ctx.lineTo(cx + r * 0.32, cy - r * 0.52);
      ctx.lineTo(cx + r * 0.32, cy + r * 0.55);
      ctx.lineTo(cx, cy + r * 0.22);
      ctx.lineTo(cx - r * 0.32, cy + r * 0.55);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.3);
      ctx.lineTo(cx, cy + r * 0.1);
      ctx.moveTo(cx - r * 0.18, cy - r * 0.1);
      ctx.lineTo(cx + r * 0.18, cy - r * 0.1);
      ctx.stroke();
    } else if (kind === 'home') {
      ctx.fillStyle = ic;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.52, cy - r * 0.05);
      ctx.lineTo(cx, cy - r * 0.52);
      ctx.lineTo(cx + r * 0.52, cy - r * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(cx - r * 0.36, cy - r * 0.05, r * 0.72, r * 0.46);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillRect(cx - r * 0.11, cy + r * 0.1, r * 0.22, r * 0.31);
    } else {
      ctx.fillStyle = game.muted ? dim : ic;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.42, cy - r * 0.16);
      ctx.lineTo(cx - r * 0.1, cy - r * 0.16);
      ctx.lineTo(cx + r * 0.18, cy - r * 0.42);
      ctx.lineTo(cx + r * 0.18, cy + r * 0.42);
      ctx.lineTo(cx - r * 0.1, cy + r * 0.16);
      ctx.lineTo(cx - r * 0.42, cy + r * 0.16);
      ctx.closePath();
      ctx.fill();
      if (game.muted) {
        ctx.strokeStyle = ACCENT;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.5, cy - r * 0.5);
        ctx.lineTo(cx + r * 0.5, cy + r * 0.5);
        ctx.stroke();
      } else {
        ctx.strokeStyle = ic;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx + r * 0.3, cy, r * 0.3, -0.9, 0.9);
        ctx.stroke();
      }
    }
    if (cb) game.frameButtons.push({ x: cx - r, y: cy - r, w: r * 2, h: r * 2, cb: cb });
  }

  /* ---------- 主菜单 ---------- */

  function renderMenu(game, decoOnly) {
    var ctx = game.ctx;
    var W = game.view.W, H = game.view.H;
    var t = game.time;
    var top = CFG.layout.backH, bottom = H - CFG.layout.panelH;

    ctx.fillStyle = 'rgba(30,26,20,0.55)';
    ctx.fillRect(0, top, W, bottom - top);

    /* 按钮块位置(先算,装饰球要用它定位)
       旧写法按屏高比例下移(top + 内容高*0.14),屏越高留白越大,按钮堆在上半部。
       改为在「顶栏下缘」与「统计行上缘」之间取中位,中位偏移上限 150px:
       小屏接近居中,大屏适度下移,不会推到屏幕中线附近。
       blockH 把演示模式链接那一行也算进去,否则装饰球会压到链接上。

       注意 H_MIN=1200 时(768×1024 的 iPad 就会被钳到这里)整块几乎顶满,
       实测只剩 4px 余量 —— 所以这块区域不能再加行,新入口只能占用已有格位。 */
    var btnBottom = 256 + 56;               /* 机台风格按钮底缘(相对 by0) */
    var linkGap = 24;                       /* 按钮底缘 → 链接文字中线 */
    var linkH = 30;                         /* 链接点击热区高(比文字行高略大) */
    var linkY0 = btnBottom + linkGap;       /* 链接中线(相对 by0) */
    var blockH = linkY0 + linkH / 2;        /* 按钮底 = 整块底 */
    var statsY = bottom - 166;              /* 统计行基线 */
    var availTop = top + 60;
    var availBot = statsY - 46;
    var centerOffset = Math.max(0, (availBot - availTop - blockH) / 2);
    var by0 = availTop + Math.min(centerOffset, 150);
    by0 = Math.max(by0, top + 24);

    /* 弹跳装饰玻璃珠:散布在按钮块下缘与统计行之间的空隙里,
       让大屏多出来的空间由装饰填充,而不是留一片空地。
       空隙不足 50px 的小屏直接不画,避免装饰球叠到统计文字上。 */
    var bandBot = statsY - 54;
    var bandTop = by0 + blockH + 18;
    var bandH = bandBot - bandTop;
    if (bandH >= 50) {
      var tints = C.marbleTints;
      for (var i = 0; i < 5; i++) {
        var mx = W * (0.13 + 0.18 * i);
        var bob = Math.abs(Math.sin(t * 1.8 + i * 1.3));
        var my = bandBot - bob * Math.min(110, bandH * 0.62);
        var mStyle = MG.collection ? MG.collection.getBallAppearance(i, tints) : null;
        var mColor = mStyle ? mStyle.color : tints[i % tints.length];
        ctx.save();
        ctx.globalAlpha = 0.95;
        drawMarble(ctx, mx, my, 13 + (i % 3) * 4, mColor, game, (t * 1.2 + i) % U.TAU, mStyle);
        ctx.restore();
      }
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (decoOnly) return;

    var bw = 420, bh = 84, bx = W / 2 - bw / 2;
    var hw = 202, gapX = 16;
    /* by0 已在上方(装饰球之前)算好 */
    button(game, bx, by0, bw, bh, '开始游戏', game._onStartGame, { primary: true, size: 36 });
    button(game, bx, by0 + 102, hw, 68, '玩法说明', game._onOpenHelp, { size: 28 });
    var colCount = MG.collection ? MG.collection.unlockedCount() : 0;
    button(game, bx + hw + gapX, by0 + 102, hw, 68, '图鉴 · ' + colCount + '/12', game._onOpenCollection, { size: 26 });

    /* 第三行:「每日挑战 / 好友排行」各占半宽,取代原来的「排行 + 声音」。
     * 声音原本在第三行右半,但顶部常驻图标里已经有一个音效开关(iconButton 'sound'),
     * 功能完全重复;换掉它不损失任何能力,还腾出了每日挑战的位置 ——
     * 比硬塞进第五行更划算(H=1200 时那一行会溢出)。
     * 按钮里带日期与今日最好成绩,让"今天还没打/打过了"一眼可见。 */
    (function () {
      var dd = new Date();
      var dateStr = (dd.getMonth() + 1) + '/' + dd.getDate();
      var bestToday = (game.dailyBestKey === U.todayKey()) ? game.dailyBest : 0;
      var dLabel = '每日挑战 ' + dateStr;
      var dSub = bestToday > 0 ? ('今日最好 +' + U.fmt(bestToday)) : '20 发比手气';
      /* 「复古街机」主题的底是奶油色,文字要用深棕;其余主题是深色底,用深灰/白 */
      var isArcTheme = (CFG.themeName === 'arcade');
      /* 先画空标签拿到按钮底板与热区,再自己叠两行文字
       * (不给 button 加参数,避免影响其它调用点) */
      button(game, bx, by0 + 184, hw, 58, '', game._onStartDaily, { size: 24 });
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      font(ctx, 21);
      ctx.fillStyle = isArcTheme ? '#7a4a1f' : '#3a3a3a';
      ctx.fillText(dLabel, bx + hw / 2, by0 + 184 + 20);
      font(ctx, 14, false);
      ctx.fillStyle = isArcTheme ? '#a8813f' : '#9a9a9a';
      ctx.fillText(dSub, bx + hw / 2, by0 + 184 + 41);
      ctx.restore();
    })();
    var rankLabel = game.platform.name === 'wechat' ? '好友排行' : '生涯战绩';
    button(game, bx + hw + gapX, by0 + 184, hw, 58, rankLabel, game._onOpenRank, { size: 24 });

    button(game, bx, by0 + 256, bw, 56, '机台风格 · ' + game.themeLabel(), game._onToggleTheme, { size: 23, bold: false });

    /* 演示模式入口:刻意做成按钮区之外的细链接,不占主按钮位、不与风格按钮抢点击,
     * 平时低透明度不吸引普通玩家,开启后变绿并显示当前状态。
     * 命中区只有一行文字高度,误触概率极低。 */
    (function () {
      var linkY = by0 + linkY0;
      var label = game.demoMode ? '● 演示模式已开启' : '演示模式(录屏用)';
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      font(ctx, 17, false);
      var tw = ctx.measureText(label).width;
      ctx.globalAlpha = game.demoMode ? 1 : 0.42;
      ctx.fillStyle = game.demoMode ? '#8affb0' : 'rgba(255,255,255,0.9)';
      ctx.fillText(label, W / 2, linkY);
      ctx.restore();
      /* 热区高度 = linkH(30px):与上方「机台风格」按钮隔 9px,
       * 与下方装饰球带隔 18px,上下都不会误触。 */
      game.frameButtons.push({
        x: W / 2 - tw / 2 - 24, y: linkY - linkH / 2, w: tw + 48, h: linkH, cb: game._onDemo
      });
    })();

    ctx.textAlign = 'center';
    font(ctx, 21, false);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    var ft = '玩具球 ' + game.prizeBallsTotal + '    礼品卡 ' + game.giftCardsTotal + '    最大单次 +' + U.fmt(game.bestWin);
    ctx.fillText(ft, W / 2, bottom - 166);

    /* 版本号:一行小字,所有界面都能看到。
     * 没有它的时候,"我跑的是不是新版"只能靠对比截图猜 —— 猜错过好几次。 */
    versionTag(ctx, W / 2, bottom - 188, SUB_ON_DARK);

    /* ---- 审核要求:健康游戏忠告 + 适龄提示(官方 CADPA 标识) ---- */
    font(ctx, 13);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText('《健康游戏忠告》', W / 2, bottom - 146);
    font(ctx, 12, false);
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.fillText('抵制不良游戏，拒绝盗版游戏。注意自我保护，谨防受骗上当。', W / 2, bottom - 122);
    ctx.fillText('适度游戏益脑，沉迷游戏伤身。合理安排时间，享受健康生活。', W / 2, bottom - 100);

    var badgeY = bottom - 52;
    /* 三级加载(带加载锁防止每帧重复发起请求):文件路径 → 内嵌 data URI → 手绘兜底 */
    if (!game.ageBadge && !game.ageBadgeLoading && !game.ageBadgeFailed) {
      game.ageBadgeLoading = true;
      try {
        var bi = game.platform.createImage();
        var failToData = function () {
          if (!MG.ageBadgeData) { game.ageBadgeLoading = false; game.ageBadgeFailed = true; return; }
          bi.onload = function () { game.ageBadgeLoading = false; game.ageBadge = bi; };
          bi.onerror = function () { game.ageBadgeLoading = false; game.ageBadgeFailed = true; };
          bi.src = MG.ageBadgeData;
        };
        bi.onload = function () { game.ageBadgeLoading = false; game.ageBadge = bi; };
        bi.onerror = failToData;
        bi.src = 'assets/logo/cadpa-8.png';
      } catch (e) {
        game.ageBadgeLoading = false;
        game.ageBadgeFailed = true;
      }
    }
    if (game.ageBadge && game.ageBadge.width > 0 && game.ageBadge.height > 0) {
      var bh2 = 64, bw2 = bh2 * (game.ageBadge.width / game.ageBadge.height);
      ctx.drawImage(game.ageBadge, W / 2 - 250, badgeY - bh2 / 2, bw2, bh2);
    } else {
      rr(ctx, W / 2 - 250, badgeY - 17, 40, 34, 8);
      ctx.fillStyle = '#2fa84f';
      ctx.fill();
      font(ctx, 18);
      ctx.fillStyle = '#ffffff';
      ctx.fillText('8+', W / 2 - 230, badgeY);
    }
    ctx.textAlign = 'left';
    font(ctx, 13, false);
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.fillText('适龄提示：本游戏适合8周岁以上用户使用', W / 2 - 150, badgeY);
  }

  /* ---------- 玩法说明 ---------- */

  function renderHelp(game) {
    var ctx = game.ctx;
    var W = game.view.W, H = game.view.H;
    ctx.fillStyle = 'rgba(25,22,18,0.5)';
    ctx.fillRect(0, 0, W, H);

    var lines = [
      '右下角先选投入弹珠数:1~5 颗',
      '投入越多倍率越高:×2 → ×3 → ×4 → ×5 → ×6',
      '倍率越高,底部亮灯的洞越少(×6 只亮 1 个)',
      '按住蓄力,松手把弹珠从右下角往上弹(点按只是轻弹)',
      '力度太小弹珠会滚回来,退还投入',
      '弹珠从亮灯的洞滑落 = 中奖,赢回 投入×倍率 颗',
      '每次中奖送玩具球,×6 以上再送礼品卡;弹珠库见底则结束'
    ];
    var cw = Math.min(690, W - 40);
    var ch = 90 + lines.length * 56 + 120;
    var cx = W / 2 - cw / 2, cy = H / 2 - ch / 2;
    card(ctx, cx, cy, cw, ch, 30);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    font(ctx, 36);
    ctx.fillStyle = INK;
    ctx.fillText('玩法说明', W / 2, cy + 56);

    font(ctx, 24, false);
    for (var i = 0; i < lines.length; i++) {
      ctx.fillStyle = i === 4 ? ACCENT : BODY;
      ctx.fillText(lines[i], W / 2, cy + 118 + i * 52);
    }

    var bw = 300, bh = 74;
    button(game, W / 2 - bw / 2, cy + ch - bh - 30, bw, bh, '返回', game._onCloseSubmenu, { primary: true, size: 30 });
  }

  /* ---------- 图鉴 · 装扮 ---------- */

  function renderCollection(game) {
    var ctx = game.ctx;
    var W = game.view.W, H = game.view.H;
    var col = MG.collection;
    if (!col) return;

    ctx.fillStyle = 'rgba(25,22,18,0.62)';
    ctx.fillRect(0, 0, W, H);

    var cw = 680, ch = Math.min(H - 100, 860);
    var cx = W / 2 - cw / 2, cy = H / 2 - ch / 2;
    card(ctx, cx, cy, cw, ch, 30);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    font(ctx, 32);
    ctx.fillStyle = INK;
    ctx.fillText('图鉴 · 装扮', cx + 32, cy + 44);

    font(ctx, 19, false);
    ctx.fillStyle = SUB;
    ctx.fillText('已收集 ' + col.unlockedCount() + '/12   ·   礼品卡 ×' + game.giftCardsTotal, cx + 32, cy + 78);

    var equipId = col.getEquippedId();
    var isAuto = equipId === 'auto';
    button(game, cx + cw - 166, cy + 28, 134, 42, isAuto ? '随机彩珠 ✓' : '切回随机', game._onEquipAuto, { primary: isAuto, size: 19 });

    /* 12 款玻璃珠网格 (3列 × 4行) */
    var items = col.items();
    var cols = 3, cellW = 196, cellH = 88, gx = 14, gy = 10;
    var gridX = cx + (cw - (cols * cellW + (cols - 1) * gx)) / 2;
    var gridY = cy + 106;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var r = Math.floor(i / cols), c = i % cols;
      var ix = gridX + c * (cellW + gx);
      var iy = gridY + r * (cellH + gy);
      var owned = col.getOwnedCount(it.id);
      var equipped = equipId === it.id;

      rr(ctx, ix, iy, cellW, cellH, 14);
      ctx.fillStyle = equipped ? '#fff3ef' : (owned > 0 ? '#f9f8f4' : '#f1f0ec');
      ctx.fill();
      ctx.strokeStyle = equipped ? ACCENT : (owned > 0 ? 'rgba(0,0,0,0.1)' : 'rgba(0,0,0,0.05)');
      ctx.lineWidth = equipped ? 2.5 : 1;
      ctx.stroke();

      var mx = ix + 30, my = iy + cellH / 2;
      if (owned > 0) {
        drawMarble(ctx, mx, my, 16, it.color, game, null, it);
      } else {
        ctx.beginPath();
        ctx.arc(mx, my, 15, 0, U.TAU);
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        ctx.fill();
        ctx.textAlign = 'center';
        font(ctx, 18);
        ctx.fillStyle = '#ffffff';
        ctx.fillText('?', mx, my + 1);
      }

      ctx.textAlign = 'left';
      font(ctx, 20);
      ctx.fillStyle = owned > 0 ? INK : SUB;
      ctx.fillText(it.name, ix + 56, iy + 30);

      font(ctx, 16, false);
      ctx.fillStyle = equipped ? ACCENT : SUB;
      ctx.fillText(equipped ? '使用中' : (owned > 0 ? '拥有 ×' + owned : '未收集'), ix + 56, iy + 58);

      if (owned > 0 && game._colItemCbs && game._colItemCbs[it.id]) {
        game.frameButtons.push({ x: ix, y: iy, w: cellW, h: cellH, cb: game._colItemCbs[it.id] });
      }
    }

    /* 机台配色主题 (2列 × 2行) */
    var secY = gridY + 4 * (cellH + gy) + 12;
    ctx.textAlign = 'left';
    font(ctx, 20);
    ctx.fillStyle = INK;
    ctx.fillText('机台主题 (每套消耗 3 张礼品卡解锁)', gridX, secY);

    var metas = CFG.themeMeta || [];
    var tw = 300, th = 64, tgx = 16, tgy = 10;
    var ty0 = secY + 24;
    for (var ti = 0; ti < metas.length; ti++) {
      var tm = metas[ti];
      var tr = Math.floor(ti / 2), tc = ti % 2;
      var tx = gridX + tc * (tw + tgx);
      var ty = ty0 + tr * (th + tgy);
      var unlocked = col.isThemeUnlocked(tm.id);
      var active = game.theme === tm.id;
      var pal = CFG.palettes[tm.id] || CFG.palettes.min;

      rr(ctx, tx, ty, tw, th, 14);
      ctx.fillStyle = active ? '#fff3ef' : '#f8f7f3';
      ctx.fill();
      ctx.strokeStyle = active ? ACCENT : 'rgba(0,0,0,0.09)';
      ctx.lineWidth = active ? 2.5 : 1;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(tx + 28, ty + th / 2, 13, 0, U.TAU);
      ctx.fillStyle = pal.cabYellow;
      ctx.fill();
      ctx.strokeStyle = pal.ledRed;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.textAlign = 'left';
      font(ctx, 21);
      ctx.fillStyle = INK;
      ctx.fillText(tm.name, tx + 52, ty + 24);

      font(ctx, 16, false);
      ctx.fillStyle = active ? ACCENT : (unlocked ? BODY : '#c77a14');
      var stTxt = active ? '当前使用' : (unlocked ? '点击切换' : ('需 ' + tm.cost + ' 张礼品卡解锁'));
      ctx.fillText(stTxt, tx + 52, ty + 46);

      if (game._themePickCbs && game._themePickCbs[tm.id]) {
        game.frameButtons.push({ x: tx, y: ty, w: tw, h: th, cb: game._themePickCbs[tm.id] });
      }
    }

    var eqItem = col.getEquippedItem();
    ctx.textAlign = 'center';
    font(ctx, 17, false);
    ctx.fillStyle = SUB;
    ctx.fillText(eqItem ? ('当前装备: ' + eqItem.name + ' · ' + eqItem.desc) : '当前装备: 随机经典彩色玻璃珠', W / 2, cy + ch - 110);

    button(game, W / 2 - 140, cy + ch - 84, 280, 60, '返回', game._onCloseSubmenu, { primary: true, size: 28 });
  }

  /* ---------- 好友排行 / 生涯战绩 ---------- */

  function renderRank(game) {
    var ctx = game.ctx;
    var W = game.view.W, H = game.view.H;
    ctx.fillStyle = 'rgba(25,22,18,0.62)';
    ctx.fillRect(0, 0, W, H);

    var isWx = game.platform.name === 'wechat';
    var cw = 660, ch = Math.min(H - 110, isWx ? 820 : 700);
    var cx = W / 2 - cw / 2, cy = H / 2 - ch / 2;
    card(ctx, cx, cy, cw, ch, 30);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    font(ctx, 34);
    ctx.fillStyle = INK;
    ctx.fillText(isWx ? '微信好友排行榜' : '生涯战绩看板', W / 2, cy + 48);

    if (isWx) {
      /* 三个榜并排:tab 宽度收到 168,否则 660 宽的卡片放不下第三块 */
      var tabW = 168, tabH = 46, tabGap = 10;
      var tabX0 = W / 2 - (tabW * 3 + tabGap * 2) / 2;
      button(game, tabX0, cy + 80, tabW, tabH, '单次最高', game._onRankTabBest, { primary: game.rankTab === 'best_win', size: 21 });
      button(game, tabX0 + tabW + tabGap, cy + 80, tabW, tabH, '玩具球榜', game._onRankTabPrizes, { primary: game.rankTab === 'total_prizes', size: 21 });
      button(game, tabX0 + (tabW + tabGap) * 2, cy + 80, tabW, tabH, '今日挑战', game._onRankTabDaily, { primary: game.rankTab === 'daily_best', size: 21 });

      var bx = cx + 30, by = cy + 144, boxW = cw - 60, boxH = ch - 300;
      rr(ctx, bx, by, boxW, boxH, 18);
      ctx.fillStyle = '#f6f5f0';
      ctx.fill();
      ctx.strokeStyle = HAIR;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      game._rankBox = { x: bx, y: by, w: boxW, h: boxH };
      /* 把贴图区域的真实尺寸同步给开放数据域。
       *
       * 这里曾经写死 w:600,h:520,而 boxH = ch - 300 随屏幕高度变化 ——
       * 两者宽高比不一致时,下面 drawImage 会把共享画布拉伸到 boxW×boxH,
       * 内容就被横向拉宽、纵向压扁(玩家截图里"他会压扁啊"就是这个)。
       * 尺寸变了才重发,避免每帧 postMessage。 */
      if (game._rankW !== boxW || game._rankH !== boxH) {
        game._rankW = boxW;
        game._rankH = boxH;
        game.platform.postOpenData({
          type: 'resize', w: Math.round(boxW), h: Math.round(boxH)
        });
      }
      /* 加载中 / 失败 / 空态都由开放数据域自己画在共享画布上 ——
       * 它才知道 getFriendCloudStorage 到底成没成功。主域只负责把画布贴上来。
       *
       * 关键:真机上共享画布**改不动尺寸**,它始终等于屏幕像素
       * (玩家截图里是 402×874,右上角印出来了)。开放数据域那边把
       * 逻辑尺寸 600×520 等比缩放进画布,实际只用到中间一块矩形。
       *
       * 所以这里必须只采样那一块,并且用完全相同的缩放系数 ——
       * 两个域各算一遍,不能靠传消息(消息可能没到,而且每帧都传太重)。
       *
       * 曾经踩过的坑:直接 drawImage(sc, bx,by,boxW,boxH) 把整张
       * 402×874 拉伸进 600×520,横向 ×1.49、纵向 ×0.595 —— 字又矮又宽,
       * 而画在 x≈568 的分数列因为超出 402 直接被裁掉,整列消失。 */
      var sc = game.platform.getSharedCanvas();
      if (sc && sc.width > 0 && sc.height > 0) {
        var kk = Math.min(sc.width / boxW, sc.height / boxH);
        if (!(kk > 0) || !isFinite(kk)) kk = 1;
        var sw = Math.min(sc.width, Math.round(boxW * kk));
        var sh = Math.min(sc.height, Math.round(boxH * kk));
        ctx.save();
        rr(ctx, bx, by, boxW, boxH, 18);
        ctx.clip();
        ctx.drawImage(sc, 0, 0, sw, sh, bx, by, boxW, boxH);
        ctx.restore();
      } else {
        font(ctx, 22, false);
        ctx.fillStyle = SUB;
        ctx.fillText('正在读取好友战绩...', W / 2, by + boxH / 2);
      }

      font(ctx, 21, false);
      ctx.fillStyle = BODY;
      if (game.rankTab === 'daily_best') {
        /* 今日榜按"当天某一局的总赢取"排,不写清楚会被当成单次最高来比 */
        var isTodayBest = game.dailyBestKey === U.todayKey() && game.dailyBest > 0;
        var dbTxt = isTodayBest ? ('今日最好 +' + U.fmt(game.dailyBest) + ' 颗') : '今日还没打';
        ctx.fillText('我的纪录: ' + dbTxt + '   ·   每日 20 发比手气', W / 2, cy + ch - 122);
      } else {
        ctx.fillText('我的纪录: 最大单次 +' + U.fmt(game.bestWin) + '   ·   累计玩具球 ×' + game.prizeBallsTotal, W / 2, cy + ch - 122);
      }

      /* 版本号 + 共享画布真实尺寸,画在卡片右上角。
       *
       * 这一行是排查用的关键证据:1.2.10 的真机截图就是靠它发现
       * 「画布402×874」—— 画布尺寸改不动,这才是分数列消失和压扁的根因。
       * 同时印出缩放系数 k,一眼能看出有没有发生缩放。 */
      var scTag = game.platform.getSharedCanvas();
      var cvTxt;
      if (scTag && scTag.width > 0) {
        var kk2 = Math.min(scTag.width / boxW, scTag.height / boxH);
        cvTxt = (scTag.width | 0) + '×' + (scTag.height | 0)
          + ' ×' + kk2.toFixed(2);
      } else {
        cvTxt = '未就绪';
      }
      ctx.save();
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.font = '16px sans-serif';
      ctx.fillStyle = 'rgba(0,0,0,0.26)';
      ctx.fillText('v' + (MG.config.VERSION || 'dev') + ' 画布' + cvTxt, cx + cw - 26, cy + 34);
      ctx.restore();
    } else {
      game._rankBox = null;
      font(ctx, 19, false);
      ctx.fillStyle = SUB;
      ctx.fillText('累计战绩与收集进度自动保存在本地', W / 2, cy + 88);

      var winRate = game.totalLaunches > 0 ? Math.round((game.totalWins / game.totalLaunches) * 100) : 0;
      var colCount = MG.collection ? MG.collection.unlockedCount() : 0;
      var stats = [
        { k: '最大单次赢珠', v: '+' + U.fmt(game.bestWin) + ' 颗', hi: true },
        { k: '最高连中纪录', v: game.bestStreak + ' 连中', hi: true },
        { k: '累计发射次数', v: U.fmt(game.totalLaunches) + ' 次', hi: false },
        { k: '总中奖 / 命中率', v: U.fmt(game.totalWins) + ' 次 (' + winRate + '%)', hi: false },
        { k: '玩具球图鉴', v: colCount + ' / 12 款 (共 ' + game.prizeBallsTotal + ')', hi: false },
        { k: '累计礼品卡', v: game.giftCardsTotal + ' 张', hi: false }
      ];
      var sw = 282, sh = 122, sgx = 24, sgy = 18;
      var sx0 = cx + (cw - (2 * sw + sgx)) / 2;
      var sy0 = cy + 122;
      for (var si = 0; si < stats.length; si++) {
        var sr = Math.floor(si / 2), sc2 = si % 2;
        var sx = sx0 + sc2 * (sw + sgx);
        var sy = sy0 + sr * (sh + sgy);
        rr(ctx, sx, sy, sw, sh, 16);
        ctx.fillStyle = '#f7f6f1';
        ctx.fill();
        ctx.strokeStyle = HAIR;
        ctx.lineWidth = 1;
        ctx.stroke();
        font(ctx, 19, false);
        ctx.fillStyle = SUB;
        ctx.fillText(stats[si].k, sx + sw / 2, sy + 38);
        font(ctx, 28);
        ctx.fillStyle = stats[si].hi ? ACCENT : INK;
        ctx.fillText(stats[si].v, sx + sw / 2, sy + 80);
      }
    }

    button(game, W / 2 - 140, cy + ch - 86, 280, 60, '返回', game._onCloseSubmenu, { primary: true, size: 28 });
  }

  /* ---------- 暂停 ---------- */

  function renderPause(game) {
    var ctx = game.ctx;
    var W = game.view.W, H = game.view.H;
    var arcade = CFG.themeName === 'arcade';
    ctx.fillStyle = arcade ? 'rgba(50,30,5,0.6)' : 'rgba(25,22,18,0.45)';
    ctx.fillRect(0, 0, W, H);

    var cw = 520, ch = 540;
    var cx = W / 2 - cw / 2, cy = H / 2 - ch / 2;
    if (arcade) {
      rr(ctx, cx, cy, cw, ch, 26);
      ctx.fillStyle = C.cream;
      ctx.fill();
      ctx.strokeStyle = '#e8b45a';
      ctx.lineWidth = 3;
      ctx.stroke();
    } else {
      card(ctx, cx, cy, cw, ch, 30);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    font(ctx, 36);
    ctx.fillStyle = arcade ? '#6b4409' : INK;
    ctx.fillText('已暂停', W / 2, cy + 56);

    var bw = 400, bh = 66, bx = W / 2 - bw / 2;
    button(game, bx, cy + 96, bw, bh, '继续游戏', game._onResume, { primary: true, size: 30 });
    button(game, bx, cy + 172, bw, bh, '重新开始', game._onRestart, { size: 28 });
    button(game, bx, cy + 242, bw, 48, '机台风格 · ' + game.themeLabel(), game._onToggleTheme, { size: 24, bold: false });
    /* 退出对局。暂停页是最需要这个出口的地方 —— 玩家想不打了却只能
     * 继续或重开,只能杀进程。 */
    button(game, bx, cy + 298, bw, 48, '返回主界面', game._onBackHome, { size: 24, bold: false });

    /* 双声道音量滑条:音效 / 音乐 各自独立 */
    var tx = cx + 60, tw = cw - 120;
    game.sliders = [
      { key: 'sfx', x: tx, w: tw, knobY: cy + 390 },
      { key: 'music', x: tx, w: tw, knobY: cy + 458 }
    ];
    var rows = [
      { sl: game.sliders[0], label: '音效', v: game.volSfx },
      { sl: game.sliders[1], label: '音乐', v: game.volMusic }
    ];
    for (var si = 0; si < rows.length; si++) {
      var row = rows[si];
      var trackY = row.sl.knobY;
      rr(ctx, tx, trackY - 6, tw, 12, 6);
      ctx.fillStyle = arcade ? 'rgba(90,55,15,0.25)' : 'rgba(0,0,0,0.08)';
      ctx.fill();
      var fv = Math.max(0, Math.min(1, row.v != null ? row.v : 0));
      var fillW = Math.round(tw * fv);
      if (fillW > 6) {
        rr(ctx, tx, trackY - 6, fillW, 12, 6);
        ctx.fillStyle = arcade ? '#a4622a' : INK;
        ctx.fill();
      }
      if (arcade) {
        ctx.beginPath();
        ctx.arc(tx + fillW, trackY, 14, 0, U.TAU);
        ctx.fillStyle = '#fff8ea';
        ctx.fill();
        ctx.strokeStyle = '#a4622a';
        ctx.lineWidth = 3;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(tx + fillW, trackY + 2, 14.5, 0, U.TAU);
        ctx.fillStyle = 'rgba(40,35,25,0.16)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(tx + fillW, trackY, 14, 0, U.TAU);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = HAIR;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.textAlign = 'left';
      font(ctx, 19, false);
      ctx.fillStyle = arcade ? C.panelText : SUB;
      ctx.fillText(row.label, tx, trackY - 26);
      ctx.textAlign = 'right';
      ctx.fillText(Math.round(fv * 100) + '%', tx + tw, trackY - 26);
    }
  }

  /* ---------- 结算 ---------- */

  function renderResult(game) {
    var ctx = game.ctx;
    var W = game.view.W, H = game.view.H;
    ctx.fillStyle = 'rgba(25,22,18,0.5)';
    ctx.fillRect(0, 0, W, H);

    var isDaily = (game.mode === 'daily');
    var hasNew = game.roundNewItems && game.roundNewItems.length > 0;
    var hasShot = !!(game.bestShot && game.bestShot.n > 1);
    /* 卡片高度按内容算,不再按屏高写死两个魔法数。
     * 写死版本在每日挑战上会多出约 200px 空白(每日没有续命/分享按钮,
     * 主指标也少一行),看起来像内容没加载完。 */
    var cw = 620;
    var blockH = isDaily ? 344 : 356;             /* 主指标区 + 两行副信息 */
    if (hasNew) blockH += 38;
    if (hasShot) blockH += 34;
    var btnH = 0;
    if (hasShot && game.bestShot.gain >= 8) btnH += 52 + 12;
    if (!isDaily && !game.revivedThisRound) btnH += 68 + 14;
    if (game.platform.isMinigame && !isDaily) btnH += 56 + 14;
    btnH += 68;                                   /* 再来一局 */
    btnH += 12 + 54;                              /* 返回主界面 */
    var ch = blockH + btnH + 40;                  /* 40 = 顶部/底部留白 */
    var cx = W / 2 - cw / 2, cy = H / 2 - ch / 2;
    card(ctx, cx, cy, cw, ch, 30);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    font(ctx, 38);
    ctx.fillStyle = INK;
    /* 每日局在开局时锁定日期;跨零点结束时标题也必须使用挑战日期,
     * 不能一边写"今日挑战结束"一边显示昨天日期。 */
    var resultDay = isDaily
      ? (game.dailyKey || game.dailyBestKey || U.todayKey())
      : '';
    var resultTitle = isDaily
      ? (resultDay === U.todayKey() ? '今日挑战结束' : resultDay + ' 挑战结束')
      : '弹珠用完啦';
    ctx.fillText(resultTitle, W / 2, cy + 68);

    font(ctx, 24, false);
    ctx.fillStyle = SUB;
    ctx.fillText('发射 ' + game.launched + ' 次 · 中奖 ' + game.wins + ' 次', W / 2, cy + 126);

    if (isDaily) {
      /* 每日挑战主指标是"本局总赢取"。单发最大收益对每日成绩没有意义,
       * 摆在那里反而会让人误以为那是排名依据,所以整块换成总收益。 */
      font(ctx, 60);
      ctx.fillStyle = ACCENT;
      ctx.fillText('共赢 +' + U.fmt(game.runEarned), W / 2, cy + 190);
      font(ctx, 24, false);
      ctx.fillStyle = SUB;
      /* 每日局在开局时锁定日期。跨零点结束时应展示那场挑战的日期,
       * 不能把昨天的成绩改称"今日最好"。 */
      var resultBest = game.dailyBestKey === resultDay ? game.dailyBest : 0;
      var bestLine = (resultDay === U.todayKey() ? '今日最好 +' : resultDay + ' 最好 +')
        + U.fmt(resultBest);
      ctx.fillText(bestLine, W / 2, cy + 240);
      if (game.dailyNewRecord) {
        var nbw = 104, nbh = 38;
        rr(ctx, W / 2 + 118, cy + 240 - nbh / 2, nbw, nbh, nbh / 2);
        ctx.fillStyle = ACCENT;
        ctx.fill();
        font(ctx, 20, false);
        ctx.fillStyle = '#fff';
        ctx.fillText('新纪录', W / 2 + 170, cy + 240);
      }
      font(ctx, 23, false);
      ctx.fillStyle = BODY;
      ctx.fillText('玩具球 ×' + game.prizeBalls + '    礼品卡 ×' + game.giftCards, W / 2, cy + 296);
    } else {
      font(ctx, 60);
      ctx.fillStyle = ACCENT;
      ctx.fillText('最大单次 +' + U.fmt(game.lastEarned), W / 2, cy + 190);

      font(ctx, 25, false);
      ctx.fillStyle = BODY;
      ctx.fillText('玩具球 ×' + game.prizeBalls + '    礼品卡 ×' + game.giftCards, W / 2, cy + 258);
      font(ctx, 24, false);
      ctx.fillStyle = SUB;
      ctx.fillText('最大单次纪录  +' + U.fmt(game.bestWin), W / 2, cy + 306);
      if (game.newRecord) {
        var bw2 = 104, bh2 = 38;
        rr(ctx, W / 2 + 118, cy + 306 - bh2 / 2, bw2, bh2, bh2 / 2);
        ctx.fillStyle = ACCENT;
        ctx.fill();
        font(ctx, 20, false);
        ctx.fillStyle = '#fff';
        ctx.fillText('新纪录', W / 2 + 170, cy + 306);
      }
    }

    var by = cy + (isDaily ? 344 : 356);
    if (hasNew) {
      font(ctx, 21);
      ctx.fillStyle = '#d97b14';
      ctx.fillText('★ 新解锁图鉴: ' + game.roundNewItems.slice(0, 2).join('、'), W / 2, by);
      by += 38;
    }
    /* 精彩一球:只在本局单发收益 ≥ 8 颗时出现 —— 太小的球回放没意思,
     * 而且会诱导每局都点,反而稀释了这个按钮的分量。 */
    if (hasShot) {
      font(ctx, 20, false);
      ctx.fillStyle = SUB;
      ctx.fillText('本局最精彩的一球:×' + game.bestShot.mult + ' 落洞 +' + U.fmt(game.bestShot.gain) + ' 颗', W / 2, by);
      by += 34;
    }

    var bw = 420, bh = 68, bx = W / 2 - bw / 2;
    if (hasShot && game.bestShot.gain >= 8) {
      button(game, bx, by, bw, 52, '▶ 回看这一球', game._onReplayShot, { size: 24 });
      by += 52 + 12;
    }
    if (!isDaily && !game.revivedThisRound) {
      var reviveN = CFG.ads ? CFG.ads.reviveBalls : 12;
      var rLabel;
      if (game.canReviveWithAd && game.canReviveWithAd()) {
        rLabel = '看视频 · 补' + reviveN + '颗续局';
      } else if (game.platform.isMinigame) {
        rLabel = '分享好友 · 补' + reviveN + '颗续局';
      } else {
        rLabel = '免费续命 · 补' + reviveN + '颗';
      }
      button(game, bx, by, bw, bh, rLabel, game._onRevive, { primary: true, size: 28 });
      by += bh + 14;
    }
    if (game.platform.isMinigame && !isDaily) {
      button(game, bx, by, bw, 56, '分享给好友', game._onShare, { size: 24 });
      by += 56 + 14;
    }
    button(game, bx, by, bw, bh,
      isDaily ? '再挑战一次' : '再来一局(补20颗)',
      game._onRestart, { primary: isDaily || !!game.revivedThisRound, size: 29 });
    by += bh + 12;

    /* 返回主界面。
     * 顶部那个小房子图标太不起眼,玩家在结算页找不到出口,只能一直"再来一局" ——
     * 所以这里给一个明确的次要按钮。比主按钮窄一圈,避免和「再来一局」抢注意力。 */
    var hw2 = 300, hh2 = 54, hx2 = W / 2 - hw2 / 2;
    button(game, hx2, by, hw2, hh2, '返回主界面', game._onBackHome, { size: 25, bold: false });
  }

  /* ================= 精彩一球回放 =================
   *
   * 直接把轨迹画在机台上:不重建物理、不重放音效,只按时间推进一个点在折线上跑。
   * 这样回放必然是"这球当时的样子",不会被后来改过的物理参数影响。 */
  function renderReplay(game) {
    var ctx = game.ctx;
    var W = game.view.W, H = game.view.H;
    var shot = game.bestShot;
    if (!shot || !shot.n) return;

    /* 用当前棋盘的机台当背景,但轨迹坐标属于旧棋盘 —— 只画轨迹本身与落洞高亮,
     * 不去对齐钉子,避免"球穿钉子"的视觉错误。 */
    ctx.fillStyle = 'rgba(20,18,15,0.72)';
    ctx.fillRect(0, 0, W, H);

    var ui = MG.ui;
    var cw = 660;
    /* 卡片高度固定,内部四块自上排下来:
     *   标题 64 / 副标题 100 / 回放面板 130..(h-170) / 进度条 h-138 / 按钮 h-104
     * 面板与进度条之间留 24px,进度条与按钮之间留 18px,按钮下留 40px。 */
    var chh = 700;
    var cx = W / 2 - cw / 2, cy = H / 2 - chh / 2;
    card(ctx, cx, cy, cw, chh, 28);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    font(ctx, 30);
    ctx.fillStyle = INK;
    ctx.fillText('精彩一球', W / 2, cy + 54);
    font(ctx, 21, false);
    ctx.fillStyle = SUB;
    ctx.fillText('×' + shot.mult + '  ·  落洞 +' + U.fmt(shot.gain) + ' 颗', W / 2, cy + 94);

    /* 回放区:把轨迹按包围盒等比缩放塞进面板里。
     * 包围盒必须把落洞点也算进去 —— 正常数据下最后一个轨迹点在洞里,
     * 但采样是 1/30s 定时,极端情况下轨迹可能比洞口少一截,
     * 那时若不并进洞口,红色高亮就会被缩放到画面外。 */
    var vx0 = cx + 34, vy0 = cy + 120, vw = cw - 68, vh = chh - 130 - 170;
    var minX = shot.holeCx, maxX = shot.holeCx;
    var minY = shot.floorY - 40, maxY = shot.floorY - 12;
    var k;
    for (k = 0; k < shot.n; k++) {
      var px = shot.path[k * 2], py = shot.path[k * 2 + 1];
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    /* 包围盒至少给 120×120,避免一条直线轨迹被放大到失真 */
    var spanX = Math.max(120, maxX - minX);
    var spanY = Math.max(120, maxY - minY);
    var sc = Math.min(vw / spanX, vh / spanY) * 0.92;
    var offX = vx0 + vw / 2 - (minX + maxX) / 2 * sc;
    var offY = vy0 + vh / 2 - (minY + maxY) / 2 * sc;

    ctx.save();
    ui.rr(ctx, vx0, vy0, vw, vh, 18);
    ctx.fillStyle = 'rgba(40,38,34,0.9)';
    ctx.fill();
    ctx.clip();

    /* 整条轨迹的淡影 */
    ctx.beginPath();
    ctx.moveTo(offX + shot.path[0] * sc, offY + shot.path[1] * sc);
    for (k = 1; k < shot.n; k++) {
      ctx.lineTo(offX + shot.path[k * 2] * sc, offY + shot.path[k * 2 + 1] * sc);
    }
    ctx.strokeStyle = 'rgba(255,209,102,0.28)';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.stroke();

    /* 已播放的部分:亮线 + 球头 */
    var t = shot.n > 1 ? (game.replayT || 0) : 1;
    var prog = U.clamp(t, 0, 1) * (shot.n - 1);
    var whole = Math.floor(prog);
    var frac = prog - whole;
    ctx.beginPath();
    ctx.moveTo(offX + shot.path[0] * sc, offY + shot.path[1] * sc);
    for (k = 1; k <= whole; k++) {
      ctx.lineTo(offX + shot.path[k * 2] * sc, offY + shot.path[k * 2 + 1] * sc);
    }
    var hx, hy;
    if (whole >= shot.n - 1) {
      hx = shot.path[(shot.n - 1) * 2];
      hy = shot.path[(shot.n - 1) * 2 + 1];
    } else {
      hx = U.lerp(shot.path[whole * 2], shot.path[(whole + 1) * 2], frac);
      hy = U.lerp(shot.path[whole * 2 + 1], shot.path[(whole + 1) * 2 + 1], frac);
      ctx.lineTo(offX + hx * sc, offY + hy * sc);
    }
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 4;
    ctx.stroke();

    /* 落洞高亮 */
    var hcx = offX + shot.holeCx * sc;
    var hcy = offY + (shot.floorY - 26) * sc;
    var pulse = 0.6 + 0.4 * Math.sin((game.time || 0) * 5);
    ui.drawGlow(ctx, hcx, hcy, 46 * pulse, 30 * pulse, C.holeLit, 0.8, game.platform);
    ctx.beginPath();
    ctx.ellipse(hcx, hcy, 26, 12, 0, 0, U.TAU);
    ctx.fillStyle = C.holeLit;
    ctx.fill();

    /* 球头 */
    var tints = C.marbleTints;
    ui.drawMarble(ctx, offX + hx * sc, offY + hy * sc, 15, tints[0], game, (game.replayT || 0) * 9, null);
    ctx.restore();

    /* 进度条:面板下缘留 24px,再下面 18px 才是按钮 */
    var pbX = cx + 70, pbW = cw - 140, pbY = vy0 + vh + 24;
    ui.rr(ctx, pbX, pbY, pbW, 8, 4);
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fill();
    ui.rr(ctx, pbX, pbY, pbW * U.clamp(t, 0, 1), 8, 4);
    ctx.fillStyle = ACCENT;
    ctx.fill();

    var bw = 300, bh = 62, bx = W / 2 - bw / 2;
    var by = pbY + 8 + 18;
    if (!game.replayDone) {
      button(game, bx, by, bw, bh, '跳过', game._onReplayDone, { size: 26 });
    } else {
      button(game, bx, by, bw, bh, '返回结算', game._onReplayDone, { primary: true, size: 26 });
    }
  }

  MG.ui = {
    rr: rr,
    font: font,
    segFont: segFont,
    rgba: rgba,
    drawGlow: drawGlow,
    drawMarble: drawMarble,
    drawStarSticker: drawStarSticker,
    drawPuppy: drawPuppy,
    button: button,
    iconButton: iconButton,
    renderMenu: renderMenu,
    renderHelp: renderHelp,
    renderCollection: renderCollection,
    renderRank: renderRank,
    renderPause: renderPause,
    renderResult: renderResult,
    renderReplay: renderReplay
  };
})(typeof GameGlobal !== 'undefined' ? GameGlobal : (typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this)));
