/* 弹弹弹珠吧 - 微信小游戏开放数据域 (openDataContext/index.js)
 * 纯原生 Canvas 2D 绘制微信好友排行榜,支持「单次最高」与「玩具球榜」切换及滑动滚动。
 */
(function () {
  'use strict';
  if (typeof wx === 'undefined' || !wx.getSharedCanvas) return;

  var sharedCanvas = wx.getSharedCanvas();
  var ctx = sharedCanvas.getContext('2d');
  var avatarCache = {};
  var rawFriends = [];
  var activeTab = 'best_win';
  var scrollY = 0;
  var viewW = 600;
  var viewH = 520;
  var visible = false;

  function parseScore(kvList, key) {
    if (!kvList || !kvList.length) return 0;
    for (var i = 0; i < kvList.length; i++) {
      if (kvList[i].key === key) {
        var raw = kvList[i].value;
        if (raw == null || raw === '') return 0;
        var n = Number(raw);
        if (!isNaN(n)) return n | 0;
        try {
          var obj = JSON.parse(raw);
          if (obj && obj.wxgame && obj.wxgame.score != null) return obj.wxgame.score | 0;
        } catch (e) { }
        return 0;
      }
    }
    return 0;
  }

  function loadAvatar(url) {
    if (!url || avatarCache[url]) return;
    var img = wx.createImage();
    avatarCache[url] = { img: img, ready: false };
    img.onload = function () {
      avatarCache[url].ready = true;
      if (visible) draw();
    };
    img.onerror = function () {
      avatarCache[url].ready = false;
    };
    img.src = url;
  }

  function rr(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function draw() {
    if (!ctx) return;
    if (sharedCanvas.width !== viewW || sharedCanvas.height !== viewH) {
      sharedCanvas.width = viewW;
      sharedCanvas.height = viewH;
    }
    ctx.clearRect(0, 0, viewW, viewH);

    var list = [];
    var i;
    for (i = 0; i < rawFriends.length; i++) {
      var u = rawFriends[i];
      var sc = parseScore(u.KVDataList, activeTab);
      list.push({
        nick: u.nickname || '弹珠玩家',
        avatar: u.avatarUrl || '',
        score: sc
      });
      if (u.avatarUrl) loadAvatar(u.avatarUrl);
    }
    list.sort(function (a, b) { return b.score - a.score; });

    if (!list.length) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '22px sans-serif';
      ctx.fillStyle = '#9a9a9a';
      ctx.fillText('暂无好友成绩，快转发挑战好友吧！', viewW / 2, viewH / 2);
      return;
    }

    var rowH = 84;
    var gap = 10;
    var pad = 14;
    var totalH = pad * 2 + list.length * rowH + Math.max(0, list.length - 1) * gap;
    var maxScroll = Math.max(0, totalH - viewH);
    if (scrollY < 0) scrollY = 0;
    if (scrollY > maxScroll) scrollY = maxScroll;

    for (i = 0; i < list.length; i++) {
      var row = list[i];
      var ry = pad + i * (rowH + gap) - scrollY;
      if (ry + rowH < 0 || ry > viewH) continue;

      rr(12, ry, viewW - 24, rowH, 16);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.06)';
      ctx.lineWidth = 1;
      ctx.stroke();

      /* 名次徽章 */
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      var rankColor = i === 0 ? '#f5a623' : (i === 1 ? '#9aa5b1' : (i === 2 ? '#cd7f32' : '#9a9a9a'));
      ctx.font = 'bold 26px sans-serif';
      ctx.fillStyle = rankColor;
      ctx.fillText(String(i + 1), 44, ry + rowH / 2);

      /* 头像 */
      var ax = 96, ay = ry + rowH / 2, ar = 24;
      var av = row.avatar ? avatarCache[row.avatar] : null;
      ctx.save();
      ctx.beginPath();
      ctx.arc(ax, ay, ar, 0, Math.PI * 2);
      ctx.clip();
      if (av && av.ready) {
        ctx.drawImage(av.img, ax - ar, ay - ar, ar * 2, ar * 2);
      } else {
        ctx.fillStyle = '#e5e3dc';
        ctx.fillRect(ax - ar, ay - ar, ar * 2, ar * 2);
      }
      ctx.restore();

      /* 昵称 */
      ctx.textAlign = 'left';
      ctx.font = '22px sans-serif';
      ctx.fillStyle = '#3a3a3a';
      var nick = row.nick.length > 9 ? row.nick.slice(0, 9) + '…' : row.nick;
      ctx.fillText(nick, 136, ry + rowH / 2);

      /* 分数 */
      ctx.textAlign = 'right';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillStyle = '#e8553f';
      var unit = activeTab === 'total_prizes' ? ' 球' : ' 颗';
      ctx.fillText((activeTab === 'best_win' && row.score > 0 ? '+' : '') + row.score + unit, viewW - 32, ry + rowH / 2);
    }
  }

  function fetchFriends() {
    if (!wx.getFriendCloudStorage) {
      draw();
      return;
    }
    wx.getFriendCloudStorage({
      keyList: ['best_win', 'total_prizes'],
      success: function (res) {
        rawFriends = (res && res.data) || [];
        if (visible) draw();
      },
      fail: function () {
        rawFriends = [];
        if (visible) draw();
      }
    });
  }

  wx.onMessage(function (msg) {
    if (!msg || !msg.type) return;
    if (msg.type === 'showRank') {
      visible = true;
      activeTab = msg.tab === 'total_prizes' ? 'total_prizes' : 'best_win';
      if (msg.w > 0) viewW = msg.w | 0;
      if (msg.h > 0) viewH = msg.h | 0;
      scrollY = 0;
      draw();
      fetchFriends();
    } else if (msg.type === 'scroll') {
      if (!visible) return;
      scrollY += (msg.dy || 0);
      draw();
    } else if (msg.type === 'hide') {
      visible = false;
      ctx && ctx.clearRect(0, 0, viewW, viewH);
    }
  });
})();
