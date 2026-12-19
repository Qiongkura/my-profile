/* 弹弹弹珠吧 - 平台适配层 (命名空间: MG.platform)
 * 一套代码适配三端:
 *   browser : 任意现代浏览器(开发/调试/网页版)
 *   wechat  : 微信小游戏 (wx)
 *   douyin  : 抖音小游戏 (tt)
 * 对上层暴露统一 API:canvas / 尺寸 / 触摸 / 键盘 / 生命周期 / 热更新 / 分享截图 / 激励广告 / 排行榜 / 存储。
 */
(function (root) {
  'use strict';
  var MG = root.MG || (root.MG = {});

  function detect() {
    if (typeof tt !== 'undefined' && tt.getSystemInfoSync) return 'douyin';
    if (typeof wx !== 'undefined' && wx.getSystemInfoSync) return 'wechat';
    return 'browser';
  }

  function metrics() {
    try {
      if (typeof tt !== 'undefined' && tt.getSystemInfoSync) {
        var t = tt.getSystemInfoSync();
        return { w: t.windowWidth || 375, h: t.windowHeight || 667, dpr: Math.min(t.pixelRatio || 2, 2) };
      }
      if (typeof wx !== 'undefined' && wx.getSystemInfoSync) {
        var s = wx.getSystemInfoSync();
        return { w: s.windowWidth || 375, h: s.windowHeight || 667, dpr: Math.min(s.pixelRatio || 2, 2) };
      }
    } catch (e) { /* fallback */ }
    var w = (typeof window !== 'undefined' && window.innerWidth) || 375;
    var h = (typeof window !== 'undefined' && window.innerHeight) || 667;
    var dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    return { w: w, h: h, dpr: Math.min(dpr, 2) };
  }

  function isSidebarLaunch(opt) {
    return !!(opt && (opt.launch_from === 'homepage' || opt.location === 'sidebar_card'));
  }

  function create() {
    var name = detect();
    var isMinigame = name !== 'browser';
    var sys = name === 'wechat' ? wx : (name === 'douyin' ? tt : null);
    var api = {
      name: name,
      isMinigame: isMinigame,
      canvas: null,
      cssW: 375, cssH: 667, dpr: 2,
      _resizeCbs: [],
      _hideCbs: [],
      _showCbs: [],
      _sidebarCbs: [],
      _keyCbs: [],
      _audioPool: {},
      _rewardedAds: {},
      _shareImg: '',
      _shareProvider: null,
      _sidebarRevisitPending: false
    };

    /* ---------- 画布与尺寸 ---------- */
    if (isMinigame) {
      api.canvas = sys.createCanvas();
    } else {
      api.canvas = document.getElementById('game');
    }

    function applySize() {
      var m = metrics();
      if (api.canvas.width === Math.round(m.w * m.dpr) && api.canvas.height === Math.round(m.h * m.dpr)) return;
      api.cssW = m.w; api.cssH = m.h; api.dpr = m.dpr;
      api.canvas.width = Math.round(m.w * m.dpr);
      api.canvas.height = Math.round(m.h * m.dpr);
      if (!isMinigame) {
        api.canvas.style.width = m.w + 'px';
        api.canvas.style.height = m.h + 'px';
      }
      for (var i = 0; i < api._resizeCbs.length; i++) api._resizeCbs[i](api);
    }
    api.applySize = applySize;
    api.onResize = function (cb) { api._resizeCbs.push(cb); };

    /* 画布全屏:胶囊坐标对齐 */
    var statusBarH = 0;
    var capsuleY = 0;
    if (isMinigame) {
      try {
        if (sys.getSystemInfoSync) {
          var si = sys.getSystemInfoSync();
          if (si && si.statusBarHeight) statusBarH = si.statusBarHeight;
        }
        if (sys.getMenuButtonBoundingClientRect) {
          var mb = sys.getMenuButtonBoundingClientRect();
          if (mb && mb.height) {
            capsuleY = (mb.top + mb.bottom) / 2;
            api._mbRaw = 'mb=' + Math.round(mb.top) + '-' + Math.round(mb.bottom);
          }
        }
        api.iconRowAdjCss = name === 'douyin' ? 21 : 0;
      } catch (e) { }
    }
    api.statusBarH = statusBarH;
    api.safeTop = 0;
    api.capsuleY = capsuleY;

    /* ---------- 抖音侧边栏复访 ---------- */
    if (name === 'douyin' && sys.getLaunchOptionsSync) {
      try {
        if (isSidebarLaunch(sys.getLaunchOptionsSync())) {
          api._sidebarRevisitPending = true;
        }
      } catch (e) { }
    }

    api.onSidebarRevisit = function (cb) {
      if (!cb) return;
      api._sidebarCbs.push(cb);
      if (api._sidebarRevisitPending) {
        api._sidebarRevisitPending = false;
        cb();
      }
    };

    api.addToSidebar = function (cb) {
      if (name === 'douyin' && typeof tt !== 'undefined' && tt.navigateToScene) {
        try {
          tt.navigateToScene({
            scene: 'sidebar',
            success: function () { if (cb) cb(true); },
            fail: function () { if (cb) cb(false); }
          });
          return;
        } catch (e) { }
      }
      if (cb) cb(false);
    };

    api.createImage = function () {
      if (isMinigame && sys.createImage) return sys.createImage();
      return new Image();
    };

    /* ---------- 前后台生命周期 & 音频打断恢复 ---------- */
    function fireHide() {
      activePoint = null;
      for (var i = 0; i < api._hideCbs.length; i++) api._hideCbs[i]();
    }
    function fireShow(res) {
      if (name === 'douyin' && isSidebarLaunch(res)) {
        if (api._sidebarCbs.length > 0) {
          for (var s = 0; s < api._sidebarCbs.length; s++) api._sidebarCbs[s]();
        } else {
          api._sidebarRevisitPending = true;
        }
      }
      for (var i = 0; i < api._showCbs.length; i++) api._showCbs[i](res);
    }

    api.onLifecycle = function (onHide, onShow) {
      if (onHide) api._hideCbs.push(onHide);
      if (onShow) api._showCbs.push(onShow);
    };

    if (isMinigame) {
      try { sys.onHide && sys.onHide(fireHide); } catch (e) { }
      try { sys.onShow && sys.onShow(fireShow); } catch (e) { }
      try { sys.onWindowResize && sys.onWindowResize(applySize); } catch (e) { }
      try { sys.onAudioInterruptionBegin && sys.onAudioInterruptionBegin(fireHide); } catch (e) { }
      try { sys.onAudioInterruptionEnd && sys.onAudioInterruptionEnd(fireShow); } catch (e) { }
    } else if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) fireHide();
        else fireShow();
      });
      if (typeof window !== 'undefined') {
        window.addEventListener('pagehide', fireHide);
      }
    }

    /* ---------- 小游戏热更新提示 ---------- */
    if (isMinigame && sys.getUpdateManager) {
      try {
        var um = sys.getUpdateManager();
        if (um && um.onUpdateReady) {
          um.onUpdateReady(function () {
            if (sys.showModal) {
              sys.showModal({
                title: '版本更新',
                content: '新版本已准备好，重启即可体验新内容',
                success: function (res) {
                  if (res && res.confirm && um.applyUpdate) um.applyUpdate();
                }
              });
            } else if (um.applyUpdate) {
              um.applyUpdate();
            }
          });
        }
      } catch (e) { }
    }

    /* ---------- 触摸输入(统一为 CSS 像素坐标) ---------- */
    var activePoint = null;
    function cancelPointer() {
      activePoint = null;
      api._fire('cancel');
    }

    /* 从按下到松手只认同一根手指。touchend 的 touches 是仍留在屏幕上的
     * 手指,要用 changedTouches 判断到底是谁松开。 */
    function pointer(type, e) {
      if (type === 'down' ? activePoint : !activePoint) return;
      var ending = type === 'up' || type === 'cancel';
      var changed = e.changedTouches && e.changedTouches.length;
      var list = changed ? e.changedTouches : (!ending && e.touches);
      var t = e, id;
      /* 部分宿主 touchend 只提供剩余触点。主手指尚在就继续蓄力。 */
      if (type === 'up' && !changed && e.touches) {
        for (var j = 0; j < e.touches.length; j++) {
          if ((e.touches[j].identifier || 0) === activePoint.id) return;
        }
      }
      if (list && list.length) {
        for (var i = 0; i < list.length; i++) {
          t = list[i];
          id = t.identifier != null ? t.identifier : 0;
          if (!activePoint || activePoint.id === id) break;
        }
        if (i === list.length) return;
      } else {
        id = e.pointerId != null ? e.pointerId : (activePoint ? activePoint.id : 0);
        if (activePoint && activePoint.id !== id) return;
      }
      if (type === 'cancel') { cancelPointer(); return; }
      var x = t.clientX != null ? t.clientX : (t.pageX != null ? t.pageX : t.x);
      var y = t.clientY != null ? t.clientY : (t.pageY != null ? t.pageY : t.y);
      var pt = x != null && y != null ? { x: x, y: y, id: id } : activePoint;
      if (!pt) return;
      activePoint = ending ? null : pt;
      api._fire(type, pt);
    }

    /* ---------- 分包加载 ---------- */
    api.loadSubpackage = function (subName, cb) {
      if (!isMinigame || !sys.loadSubpackage) { if (cb) cb(true); return; }
      try {
        sys.loadSubpackage({
          name: subName,
          success: function () { if (cb) cb(true); },
          fail: function () { if (cb) cb(false); }
        });
      } catch (e) { if (cb) cb(false); }
    };

    if (isMinigame) {
      sys.onTouchStart(function (e) { pointer('down', e); });
      sys.onTouchMove(function (e) { pointer('move', e); });
      sys.onTouchEnd(function (e) { pointer('up', e); });
      sys.onTouchCancel && sys.onTouchCancel(function (e) { pointer('cancel', e || {}); });
    } else {
      var cvs = api.canvas;
      if (window.PointerEvent) {
        cvs.addEventListener('pointerdown', function (e) {
          if (e.isPrimary === false || e.button !== 0 || activePoint) return;
          try { if (cvs.setPointerCapture) cvs.setPointerCapture(e.pointerId); } catch (err) { }
          pointer('down', e);
          e.preventDefault();
        });
        cvs.addEventListener('pointermove', function (e) { pointer('move', e); });
        cvs.addEventListener('pointerup', function (e) { pointer('up', e); e.preventDefault(); });
        cvs.addEventListener('pointercancel', function (e) { pointer('cancel', e); });
        cvs.addEventListener('lostpointercapture', function (e) { pointer('cancel', e); });
      } else {
        cvs.addEventListener('touchstart', function (e) { pointer('down', e); e.preventDefault(); }, { passive: false });
        cvs.addEventListener('touchmove', function (e) { pointer('move', e); e.preventDefault(); }, { passive: false });
        cvs.addEventListener('touchend', function (e) { pointer('up', e); e.preventDefault(); }, { passive: false });
        cvs.addEventListener('touchcancel', function (e) { pointer('cancel', e); });
        cvs.addEventListener('mousedown', function (e) { if (e.button === 0) pointer('down', e); });
        window.addEventListener('mousemove', function (e) { pointer('move', e); });
        window.addEventListener('mouseup', function (e) { pointer('up', e); });
      }
      window.addEventListener('blur', cancelPointer);
      document.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });

      /* 浏览器键盘快捷键: 空格/↑/回车蓄力发射, ←/→拨球, 1~5选档, P/Esc暂停, M静音 */
      function emitKey(ev, isDown) {
        var tag = ev.target && ev.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        var code = ev.code || '';
        var key = ev.key || '';
        var msg = null;
        if (code === 'Space' || code === 'ArrowUp' || code === 'Enter' || key === ' ' || key === 'ArrowUp' || key === 'Enter') {
          if (isDown && ev.repeat) return;
          msg = { action: 'charge', down: isDown, code: code || key };
          ev.preventDefault();
        } else if (!ev.altKey && !ev.ctrlKey && !ev.metaKey && /^(ArrowLeft|ArrowRight)$/.test(code || key)) {
          ev.preventDefault();
          if (isDown && !ev.repeat) msg = { action: 'nudge', direction: (code || key) === 'ArrowLeft' ? -1 : 1 };
        } else if (isDown && !ev.repeat) {
          if (/^Digit[1-5]$/.test(code)) {
            msg = { action: 'tier', index: parseInt(code.charAt(5), 10) - 1 };
          } else if (key >= '1' && key <= '5') {
            msg = { action: 'tier', index: parseInt(key, 10) - 1 };
          } else if (code === 'KeyP' || code === 'Escape' || key === 'p' || key === 'P' || key === 'Escape') {
            msg = { action: 'pause' };
          } else if (code === 'KeyM' || key === 'm' || key === 'M') {
            msg = { action: 'mute' };
          }
        }
        if (msg) {
          for (var ki = 0; ki < api._keyCbs.length; ki++) api._keyCbs[ki](msg);
        }
      }
      window.addEventListener('keydown', function (e) { emitKey(e, true); });
      window.addEventListener('keyup', function (e) { emitKey(e, false); });
    }

    api.onKey = function (cb) { if (cb) api._keyCbs.push(cb); };

    api.volume = 0.8;

    api._handlers = { down: [], move: [], up: [], cancel: [] };
    api.onTouch = function (type, cb) { api._handlers[type].push(cb); };
    api._fire = function (type, pt) {
      var hs = api._handlers[type];
      for (var i = 0; i < hs.length; i++) hs[i](pt);
    };

    /* ---------- 存储 ---------- */
    api.storage = {
      get: function (key, def) {
        try {
          if (isMinigame) {
            var v = sys.getStorageSync(key);
            return (v === '' || v == null) ? def : v;
          }
          var raw = window.localStorage.getItem(key);
          return raw == null ? def : JSON.parse(raw);
        } catch (e) { return def; }
      },
      set: function (key, val) {
        try {
          if (isMinigame) sys.setStorageSync(key, val);
          else window.localStorage.setItem(key, JSON.stringify(val));
        } catch (e) { /* ignore */ }
      }
    };

    /* ---------- 震动 ---------- */
    api.vibrate = function () {
      try {
        if (name === 'wechat' && wx.vibrateShort) wx.vibrateShort({ type: 'light' });
        else if (name === 'douyin' && tt.vibrateShort) tt.vibrateShort({});
        else if (navigator && navigator.vibrate) navigator.vibrate(20);
      } catch (e) { /* ignore */ }
    };

    /* ---------- 小游戏端音效播放(环形实例池) ---------- */
    api.playSound = function (sndName, vol) {
      if (!isMinigame) return false;
      var master = api.volume != null ? api.volume : 0.8;
      var base = vol != null ? vol : 1;
      var finalVol = Math.max(0, Math.min(1, base * master));
      if (finalVol <= 0.001) return true;
      try {
        var pool = api._audioPool;
        var slot = pool[sndName];
        var cap = sndName === 'peg' ? 4 : 2;
        if (!slot) {
          slot = { idx: 0, list: [] };
          pool[sndName] = slot;
        }
        var au = slot.list[slot.idx];
        if (!au) {
          try {
            au = sys.createInnerAudioContext({ useWebAudioImplement: true });
          } catch (e0) {
            au = sys.createInnerAudioContext();
          }
          au.src = 'assets/sounds/' + sndName + '.wav';
          au.obeyMuteSwitch = true;
          slot.list[slot.idx] = au;
        }
        slot.idx = (slot.idx + 1) % cap;
        try { au.stop(); } catch (e) { }
        au.volume = finalVol;
        au.play();
        return true;
      } catch (e) { return false; }
    };

    /* ---------- 背景音乐 ---------- */
    api.createInnerAudio = function () {
      try { return sys.createInnerAudioContext(); } catch (e) { return null; }
    };

    /* ---------- 离屏画布 ---------- */
    api.createOffscreen = function (w, h) {
      var c;
      if (isMinigame) c = sys.createCanvas();
      else c = document.createElement('canvas');
      c.width = w; c.height = h;
      return c;
    };

    /* ---------- 分享、被动转发、朋友圈与 5:4 动态截图 ---------- */
    api.captureShareCard = function () {
      if (!isMinigame || !api.canvas || !api.canvas.toTempFilePathSync) return '';
      try {
        var cw = api.canvas.width || 750;
        var ch = api.canvas.height || 1334;
        var cropW = cw;
        var cropH = Math.min(ch, Math.round(cw * 4 / 5));
        var cropY = Math.max(0, Math.round((ch - cropH) * 0.42));
        var path = api.canvas.toTempFilePathSync({
          x: 0,
          y: cropY,
          width: cropW,
          height: cropH,
          destWidth: 500,
          destHeight: 400,
          fileType: 'jpg',
          quality: 0.85
        });
        if (path) api._shareImg = path;
        return api._shareImg || '';
      } catch (e) {
        return '';
      }
    };

    api.share = function (title, imageUrl) {
      var img = imageUrl || api._shareImg;
      var payload = { title: title };
      if (img) payload.imageUrl = img;
      try {
        if (name === 'wechat' && wx.shareAppMessage) {
          wx.shareAppMessage(payload);
          return true;
        }
        if (name === 'douyin' && tt.shareAppMessage) {
          tt.shareAppMessage(payload);
          return true;
        }
      } catch (e) { /* ignore */ }
      return false;
    };

    api.setShareProvider = function (fn) {
      api._shareProvider = fn;
    };

    if (isMinigame) {
      try {
        if (sys.showShareMenu) {
          sys.showShareMenu({
            withShareTicket: true,
            menus: ['shareAppMessage', 'shareTimeline'],
            fail: function () {
              try { sys.showShareMenu({}); } catch (e2) { }
            }
          });
        }
      } catch (e) {
        try { sys.showShareMenu && sys.showShareMenu({}); } catch (e2) { }
      }
      try {
        if (sys.onShareAppMessage) {
          sys.onShareAppMessage(function () {
            var info = api._shareProvider ? api._shareProvider('app') : { title: '童年街机玻璃弹珠机，快来比比手气！' };
            var res = { title: (info && info.title) || '弹弹弹珠吧' };
            var img = (info && info.imageUrl) || api._shareImg;
            if (img) res.imageUrl = img;
            if (info && info.query) res.query = info.query;
            return res;
          });
        }
      } catch (e) { }
      try {
        if (name === 'wechat' && wx.onShareTimeline) {
          wx.onShareTimeline(function () {
            var info = api._shareProvider ? api._shareProvider('timeline') : { title: '我在「弹弹弹珠吧」怀旧中奖啦！' };
            var res = { title: (info && info.title) || '弹弹弹珠吧' };
            var img = (info && info.imageUrl) || api._shareImg;
            if (img) res.imageUrl = img;
            return res;
          });
        }
      } catch (e) { }
    }

    /* ---------- 激励视频广告位预留 ---------- */
    api.hasRewardedAd = function (unitId) {
      return !!(isMinigame && unitId && sys && sys.createRewardedVideoAd);
    };

    api.showRewardedAd = function (unitId, cb) {
      if (!api.hasRewardedAd(unitId)) {
        if (cb) cb(false);
        return;
      }
      try {
        var entry = api._rewardedAds[unitId];
        if (!entry) {
          var ad = sys.createRewardedVideoAd({ adUnitId: unitId });
          entry = { ad: ad, cb: null };
          ad.onClose(function (res) {
            var fn = entry.cb;
            entry.cb = null;
            var ok = !res || res.isEnded !== false;
            if (fn) fn(ok);
          });
          ad.onError(function () {
            var fn = entry.cb;
            entry.cb = null;
            if (fn) fn(false);
          });
          api._rewardedAds[unitId] = entry;
        }
        entry.cb = cb || null;
        var pShow = entry.ad.show();
        if (pShow && pShow.catch) {
          pShow.catch(function () {
            entry.ad.load()
              .then(function () { return entry.ad.show(); })
              .catch(function () {
                var fn = entry.cb;
                entry.cb = null;
                if (fn) fn(false);
              });
          });
        }
      } catch (e) {
        if (cb) cb(false);
      }
    };

    /* ---------- 微信云成绩 & 开放数据域桥接 ----------
     * 主域只发送完整、可重复应用的本地快照。云端读取、逐项取 max、
     * 失败重试和单日日期校验全部放在开放数据域,避免这里出现覆盖写。 */
    function postScoreSnapshot(bestWin, totalPrizes, dailyBest, dailyKey, hasDailyKey) {
      if (name !== 'wechat') return false;
      var msg = {
        type: 'syncScore',
        self: {
          'best_win': Math.max(0, Number(bestWin) | 0),
          'total_prizes': Math.max(0, Number(totalPrizes) | 0),
          'daily_best': Math.max(0, Number(dailyBest) | 0)
        }
      };
      if (hasDailyKey) msg.daily_key = dailyKey == null ? '' : String(dailyKey);
      return api.postOpenData(msg);
    }

    api.uploadScore = function (bestWin, totalPrizes, dailyBest, dailyKey) {
      return postScoreSnapshot(bestWin, totalPrizes, dailyBest, dailyKey, arguments.length > 3);
    };

    api.syncAllScores = function (bestWin, totalPrizes, dailyBest, dailyKey) {
      return postScoreSnapshot(bestWin, totalPrizes, dailyBest, dailyKey, arguments.length > 3);
    };

    api.postOpenData = function (msg) {
      if (name !== 'wechat' || !wx.getOpenDataContext) return false;
      try {
        var odc = wx.getOpenDataContext();
        if (odc && odc.postMessage) {
          odc.postMessage(msg);
          return true;
        }
      } catch (e) { /* ignore */ }
      return false;
    };

    /* ---------- 好友榜授权 ----------
     *
     * 文档说 wx.getFriendCloudStorage 需要 scope.WxFriendInteraction,
     * 但真机实测(2026-11):调 wx.authorize 申请它既不弹窗、也不产生
     * 任何权限记录,getSetting 里压根没有这一项,设置页也没有对应开关。
     * 也就是说这个 scope 在当前环境下申请不到,不能拿它当前置条件 ——
     * 按"没授权就不拉"处理只会把本来能用的榜单挡死。
     *
     * 所以这里只做一件事:非阻塞地试一次。支持的环境会弹窗,
     * 不支持的环境静默失败,两种情况都不影响真正去拉数据。 */
    api.ensureFriendAuth = function (cb) {
      cb = cb || function () { };
      if (name !== 'wechat' || !wx.authorize) { cb('unsupported'); return; }
      /* 已经明确拒绝过就别再烦用户 */
      var ask = function () {
        try {
          wx.authorize({
            scope: 'scope.WxFriendInteraction',
            success: function () { cb('ok'); },
            fail: function () { cb('denied'); }
          });
        } catch (e) { cb('unsupported'); }
      };
      if (!wx.getSetting) { ask(); return; }
      try {
        wx.getSetting({
          success: function (res) {
            var st = ((res && res.authSetting) || {})['scope.WxFriendInteraction'];
            if (st === false) { cb('denied'); return; }
            if (st === true) { cb('ok'); return; }
            ask();
          },
          fail: ask
        });
      } catch (e) { ask(); }
    };

    api.getSharedCanvas = function () {
      if (name !== 'wechat' || !wx.getOpenDataContext) return null;
      try {
        var odc = wx.getOpenDataContext();
        return odc ? odc.canvas : null;
      } catch (e) {
        return null;
      }
    };

    api.setPreferredFramesPerSecond = function (fps) {
      try {
        if (isMinigame && sys.setPreferredFramesPerSecond) sys.setPreferredFramesPerSecond(fps);
      } catch (e) { }
    };

    applySize();
    if (!isMinigame && typeof window !== 'undefined') {
      var resizeTimer = 0;
      window.addEventListener('resize', function () {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(applySize, 120);
      });
    }
    return api;
  }

  MG.platform = { create: create, detect: detect };
})(typeof GameGlobal !== 'undefined' ? GameGlobal : (typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this)));
