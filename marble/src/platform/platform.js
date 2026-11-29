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
    function normTouch(e) {
      var t = (e.touches && e.touches.length ? e.touches[0] : (e.changedTouches && e.changedTouches.length ? e.changedTouches[0] : e));
      var x = t.clientX != null ? t.clientX : (t.pageX != null ? t.pageX : (t.x || 0));
      var y = t.clientY != null ? t.clientY : (t.pageY != null ? t.pageY : (t.y || 0));
      return { x: x, y: y, id: t.identifier != null ? t.identifier : 0 };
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
      sys.onTouchStart(function (e) { api._fire('down', normTouch(e)); });
      sys.onTouchMove(function (e) { api._fire('move', normTouch(e)); });
      sys.onTouchEnd(function (e) { api._fire('up', normTouch(e)); });
      sys.onTouchCancel && sys.onTouchCancel(function (e) { api._fire('up', normTouch(e)); });
    } else {
      var cvs = api.canvas;
      if (window.PointerEvent) {
        cvs.addEventListener('pointerdown', function (e) { api._fire('down', { x: e.clientX, y: e.clientY, id: e.pointerId }); e.preventDefault(); });
        cvs.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse' || e.isPrimary) api._fire('move', { x: e.clientX, y: e.clientY, id: e.pointerId }); });
        cvs.addEventListener('pointerup', function (e) { api._fire('up', { x: e.clientX, y: e.clientY, id: e.pointerId }); e.preventDefault(); });
        cvs.addEventListener('pointercancel', function (e) { api._fire('up', { x: e.clientX, y: e.clientY, id: e.pointerId }); });
      } else {
        cvs.addEventListener('touchstart', function (e) { api._fire('down', normTouch(e)); e.preventDefault(); }, { passive: false });
        cvs.addEventListener('touchmove', function (e) { api._fire('move', normTouch(e)); e.preventDefault(); }, { passive: false });
        cvs.addEventListener('touchend', function (e) { api._fire('up', normTouch(e)); e.preventDefault(); }, { passive: false });
        cvs.addEventListener('mousedown', function (e) { api._fire('down', { x: e.clientX, y: e.clientY, id: 0 }); });
        cvs.addEventListener('mousemove', function (e) { api._fire('move', { x: e.clientX, y: e.clientY, id: 0 }); });
        cvs.addEventListener('mouseup', function (e) { api._fire('up', { x: e.clientX, y: e.clientY, id: 0 }); });
      }
      document.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });

      /* 浏览器键盘快捷键: 空格/↑/回车蓄力发射, 1~5选档, P/Esc暂停, M静音 */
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

    api._handlers = { down: [], move: [], up: [] };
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

    /* ---------- 微信云托管排行榜 & 开放数据域桥接 ----------
     *
     * 上报策略(这几点都是被"好友榜一片空白"逼出来的):
     *   1. 失败要重试。setUserCloudStorage 是异步的,网络抖动一次成绩就没了,
     *      而这类上报没有用户可见的失败提示,丢了玩家也不知道。
     *   2. 只在数值变大时才写。微信的 KV 是按 key 覆盖的,但主题/图鉴等页面
     *      会频繁触发上报,每次都写一遍既费流量又容易撞频率限制。
     *   3. 记录已上报的最高值,避免"这局打得烂把历史最好成绩覆盖掉"的错觉。
     *      (微信服务端其实不会降,但本地记一份便于判断要不要发请求。) */
    var _lastUpload = { best_win: -1, total_prizes: -1, daily_best: -1 };
    var _dailyStamp = '';   /* _lastUpload.daily_best 对应的日期 */

    function dailyToday() {
      var d = new Date();
      var m = d.getMonth() + 1;
      var day = d.getDate();
      return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
    }

    /* 每日榜的值必须带日期戳("2026-11-29|37")。
     * 只存分数的话,昨天的成绩在新的一天仍然挂在「今日」榜上,
     * 而玩家今天不一定会再打一盘去把它覆盖掉。 */
    function encodeDaily(score, stamp) { return stamp + '|' + score; }

    function decodeDaily(raw) {
      var s = String(raw == null ? '' : raw);
      var bar = s.indexOf('|');
      if (bar < 0) return { stamp: '', score: Number(s) | 0 };
      return { stamp: s.slice(0, bar), score: Number(s.slice(bar + 1)) | 0 };
    }

    function pushKV(list, retry) {
      if (!list.length) return;
      try {
        wx.setUserCloudStorage({
          KVDataList: list,
          success: function () {
            for (var i = 0; i < list.length; i++) {
              var k = list[i].key;
              var v;
              if (k === 'daily_best') {
                var dec = decodeDaily(list[i].value);
                if (dec.stamp !== _dailyStamp) continue;
                v = dec.score;
              } else {
                v = Number(list[i].value) | 0;
              }
              if (v > (_lastUpload[k] || 0)) _lastUpload[k] = v;
            }
          },
          fail: function () {
            /* 只重试一次:避免断网时无限循环打满调用次数 */
            if (retry > 0) {
              setTimeout(function () { pushKV(list, retry - 1); }, 800);
            }
          }
        });
      } catch (e) { /* 老版本基础库没有该 API,忽略 */ }
    }

    /* 跨天时昨天的基准作废:今天的分数即使比昨天低也要重新上报 */
    function rollDailyStamp() {
      var stamp = dailyToday();
      if (stamp !== _dailyStamp) {
        _dailyStamp = stamp;
        _lastUpload.daily_best = -1;
      }
      return stamp;
    }

    /* 组装请求体:只有比"已上报值"更大的项才发出去。
     * 每日成绩额外要求 > 0 —— 0 代表"今天还没打过",写上去只会污染榜单。 */
    function buildList(bw, tp, db, stamp) {
      var list = [];
      if (bw > (_lastUpload.best_win || 0)) list.push({ key: 'best_win', value: String(bw) });
      if (tp > (_lastUpload.total_prizes || 0)) list.push({ key: 'total_prizes', value: String(tp) });
      if (db > 0 && db > (_lastUpload.daily_best || 0) && stamp) {
        list.push({ key: 'daily_best', value: encodeDaily(db, stamp) });
      }
      return list;
    }

    api.uploadScore = function (bestWin, totalPrizes, dailyBest) {
      if (name !== 'wechat' || !wx.setUserCloudStorage) return;
      var stamp = rollDailyStamp();
      pushKV(buildList(Number(bestWin) | 0, Number(totalPrizes) | 0, Number(dailyBest) | 0, stamp), 1);
    };

    /* 首次进游戏时把本地历史成绩同步上去。
     * 不补报的话,老玩家升级后只要没打出更好的成绩,好友榜里就一直缺他。
     *
     * 但不能无条件覆盖:setUserCloudStorage 是直接写的,不是取 max。
     * 玩家在 A 机上打到 800,换 B 机(本地存档只有 500)一进来就补报 500,
     * 榜上的 800 就被打回去了。所以先读自己在云端的既有值当基准,
     * 只推"本地更大"的那部分。读不到(接口不可用/失败)再退回直接补报。 */
    api.syncAllScores = function (bestWin, totalPrizes, dailyBest) {
      if (name !== 'wechat' || !wx.setUserCloudStorage) return;
      var stamp = rollDailyStamp();
      var bw = Number(bestWin) | 0;
      var tp = Number(totalPrizes) | 0;
      var db = Number(dailyBest) | 0;
      var fallback = function () { pushKV(buildList(bw, tp, db, stamp), 1); };
      if (typeof wx.getUserCloudStorage !== 'function') { fallback(); return; }
      try {
        wx.getUserCloudStorage({
          keyList: ['best_win', 'total_prizes', 'daily_best'],
          success: function (res) {
            var kv = (res && res.KVDataList) || [];
            for (var i = 0; i < kv.length; i++) {
              var k = kv[i].key;
              var remote;
              if (k === 'daily_best') {
                var dec = decodeDaily(kv[i].value);
                /* 云端存的是前一天的每日成绩时不算数 */
                remote = dec.stamp === stamp ? dec.score : 0;
              } else {
                remote = Number(kv[i].value) | 0;
              }
              if (remote > (_lastUpload[k] || 0)) _lastUpload[k] = remote;
            }
            fallback();
          },
          fail: fallback
        });
      } catch (e) { fallback(); }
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
     * 微信好友榜不是"登录"问题,而是 scope.WxFriendInteraction 授权:
     *   - wx.getFriendCloudStorage 需要这个 scope,不授权就拉不到任何好友数据
     *     (返回空数组,画面上就是"暂无好友成绩" —— 看起来像没人玩,其实是没授权)
     *   - 只有主域能调 wx.authorize;开放数据域里没有这个接口
     *   - 一旦授权或拒绝都会被记住,直到用户删除小程序,所以不必每次问
     *
     * 策略:进排行页时先查 getSetting,没授权才弹窗。不放在启动时,
     * 一上来就要朋友信息容易直接被拒。 */
    api.friendScope = 'scope.WxFriendInteraction';

    api.ensureFriendAuth = function (cb) {
      cb = cb || function () { };
      if (name !== 'wechat' || !wx.authorize) { cb('unsupported'); return; }
      var ask = function () {
        wx.authorize({
          scope: 'scope.WxFriendInteraction',
          success: function () { cb('ok'); },
          /* 用户点拒绝 / 之前拒过:不要反复弹,引导去设置页自己开 */
          fail: function () { cb('denied'); }
        });
      };
      if (!wx.getSetting) { ask(); return; }
      try {
        wx.getSetting({
          success: function (res) {
            var au = (res && res.authSetting) || {};
            var st = au['scope.WxFriendInteraction'];
            if (st === true) cb('ok');
            else if (st === false) cb('denied');
            else ask();
          },
          fail: ask
        });
      } catch (e) { ask(); }
    };

    /* 被拒过的用户只能自己进设置页打开,给个入口 */
    api.openFriendAuthSetting = function (cb) {
      cb = cb || function () { };
      if (name !== 'wechat' || !wx.openSetting) { cb(false); return; }
      try {
        wx.openSetting({
          success: function (res) {
            cb(!!(res && res.authSetting && res.authSetting['scope.WxFriendInteraction']));
          },
          fail: function () { cb(false); }
        });
      } catch (e) { cb(false); }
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
