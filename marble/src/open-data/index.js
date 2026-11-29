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
  var rawSelf = null;          /* 自己在好友列表里的条目(可能没有) */
  var activeTab = 'best_win';
  var scrollY = 0;
  var viewW = 600;
  var viewH = 520;
  var visible = false;
  var loading = true;          /* 首次拉取未完成:此时不要显示"暂无好友" */
  var failed = false;          /* 拉取报错:要和"确实没数据"区分开 */
  var failText = '';           /* 微信返回的 errMsg/错误码,直接显示出来便于排查 */
  var selfScore = null;        /* 主域传来的自己的成绩,好友数据拿不到时兜底显示 */

  /* 三个榜单的元信息:单位、是否加正号、空态文案 */
  var TABS = {
    best_win: { unit: ' 颗', plus: true, empty: '暂无好友成绩，快转发挑战好友吧！' },
    total_prizes: { unit: ' 球', plus: false, empty: '暂无好友成绩，快转发挑战好友吧！' },
    daily_best: { unit: ' 颗', plus: true, empty: '今天还没有好友完成每日挑战' }
  };
  function tabMeta() { return TABS[activeTab] || TABS.best_win; }

  /* 今天的日期键,必须与主域 util.todayKey 的格式完全一致。
   * 开放数据域是独立 JS 环境,拿不到主域的 MG.util,只能各写一份。 */
  function todayKey() {
    var d = new Date();
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }

  /* 每日成绩编码为 "2026-11-29|37",不是今天的就当作没有成绩 */
  function parseDaily(raw) {
    var s = String(raw == null ? '' : raw);
    var bar = s.indexOf('|');
    if (bar < 0) return 0;                       /* 旧格式没有日期,无法判断归属 */
    if (s.slice(0, bar) !== todayKey()) return 0;
    var n = Number(s.slice(bar + 1));
    return isNaN(n) ? 0 : (n | 0);
  }

  function parseScore(kvList, key) {
    if (!kvList || !kvList.length) return 0;
    for (var i = 0; i < kvList.length; i++) {
      if (kvList[i].key === key) {
        var raw = kvList[i].value;
        if (raw == null || raw === '') return 0;
        if (key === 'daily_best') return parseDaily(raw);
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

  /* ================= 文字宽度:不信任 measureText =================
   *
   * 真机截图证据:共享画布上 ctx.measureText('好友战绩加载失败') 返回了一个
   * 8 左右的值(真值 ≈ 192),导致按 (viewW - mw)/2 算出的起点正好落在画布
   * 正中,文字从中间往右画、被右边裁掉。早期我写的 `if (!mw)` 兜底只挡住
   * "返回 0",挡不住"返回一个垃圾小值" —— 这正是排行榜一直没修好的原因。
   *
   * 现在改成:自己按字符算一个**保守上界**,测量值只有在合理区间内才采信,
   * 否则直接用估算。估算偏大只会让文字微微偏左,绝不会溢出。 */
  function estimateWidth(text, size) {
    var w = 0;
    var s = String(text == null ? '' : text);
    for (var i = 0; i < s.length; i++) {
      /* CJK 按 1.2em(多数中文字体的字宽正好 1.0em,留 20% 余量);
         半角按 0.62em(等宽数字/字母在 sans-serif 下约 0.5~0.6em) */
      w += (s.charCodeAt(i) > 0x2e80 ? 1.2 : 0.62);
    }
    return w * size;
  }

  /* 取"可信宽度":测量值落在估算值的 0.6~1.5 倍之间才用,否则用估算。
   * 上下界都要设 —— 真机上既出现过返回垃圾小值,也可能返回 0。 */
  function textWidth(text, size) {
    var est = estimateWidth(text, size);
    var m = 0;
    try {
      var r = ctx.measureText(String(text == null ? '' : text));
      m = (r && r.width) || 0;
    } catch (e) { m = 0; }
    if (!(m > est * 0.6 && m < est * 1.5)) return est;
    /* 测量可信时也要和估算取大者:字体回退到更宽的字形时测量会偏小 */
    return Math.max(m, est * 0.85);
  }

  function draw() {
    if (!ctx) return;
    /* 画布尺寸由 viewW/viewH 决定,不能反过来读画布。
     *
     * 这里踩过一个坑:上一版写成 `LH = sharedCanvas.height`,想"以画布为准"
     * 防止尺寸不同步。但共享画布的初始高度往往不是我们想要的值(实测
     * 会残留一个更高的尺寸),于是一屏塞进 9 行、每行 84px,总高约 846;
     * 主域再用 drawImage 把这个 846 高的画布压进 520 高的画框 ——
     * 纵向压缩 1.63 倍,玩家看到的就是"字被压扁"。
     *
     * 正确方向:viewW/viewH 来自主域(showRank / resize 消息),画布跟着它走;
     * 只有从没收到过消息(初始 0)时才退回画布自身尺寸。 */
    var LW = viewW > 0 ? viewW : (sharedCanvas.width | 0);
    var LH = viewH > 0 ? viewH : (sharedCanvas.height | 0);
    if (LW <= 0) LW = 600;
    if (LH <= 0) LH = 520;
    viewW = LW;
    viewH = LH;

    if (sharedCanvas.width !== LW || sharedCanvas.height !== LH) {
      sharedCanvas.width = LW;
      sharedCanvas.height = LH;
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
        score: sc,
        /* 微信返回里 isSelf 用于标记自己那一行 */
        self: !!u.isSelf,
        openid: u.openid || ''
      });
      if (u.avatarUrl) loadAvatar(u.avatarUrl);
    }
    /* 好友数据拉不到,但主域给了自己的成绩:至少画出"我"这一行。
     * 比一片空白好得多,而且能顺带证明"上报链路本身是通的"——
     * 如果这里显示的是自己刚打出的分,那问题一定在拉取(授权),
     * 不在上报。 */
    if (selfScore) {
      var mySc = selfScore[activeTab];
      if (mySc == null) mySc = 0;
      if (typeof mySc === 'string') mySc = parseDaily(mySc);
      /* 只在分数 > 0 时才加"我"这一行:0 分加进来只是一条「—」,
       * 还不如老实显示"加载失败" */
      if (mySc > 0) {
        var hasSelf = false;
        for (i = 0; i < list.length; i++) {
          if (list[i].self) { hasSelf = true; break; }
        }
        if (!hasSelf) {
          list.push({
            nick: '我',
            avatar: '',
            score: mySc | 0,
            self: true,
            openid: ''
          });
        }
      }
    }

    /* 分数相同按昵称排,保证名次稳定(否则每次拉取顺序都变,用户会觉得在跳) */
    list.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return String(a.nick) < String(b.nick) ? -1 : 1;
    });

    /* 全是 0 分等于这个榜还没有任何成绩(今日榜尤其常见:好友今天都没打)。
     * 这时画一整列「—」会让人以为加载失败了,直接给空态文案。
     * 但如果拉取本身失败了,就不能走空态 —— 要说"加载失败",
     * 否则玩家会以为真没人玩。失败且手里一行都没有时才走失败态;
     * 失败但有自己的成绩,就照常画列表,底部另压一条错误提示。 */
    var anyScore = false;
    for (i = 0; i < list.length; i++) {
      if (list[i].score > 0) { anyScore = true; break; }
    }

    if (!list.length || (!anyScore && !failed)) {
      /* 这里不用 textAlign='center' 居中画提示。
       * 真机上出现过 textAlign 没生效、文字从中间往右溢出并被裁掉的情况
       * (基础库对共享画布上下文的状态重置不一致)。改成自己算宽度、
       * 按 x 为中心左起点绘制,不依赖 context 的对齐状态。 */
      var msg = '';
      var msgColor = '#9a9a9a';
      var msgSize = 22;
      var subMsg = '';
      if (loading) {
        msg = '正在读取好友战绩…';
      } else if (failed) {
        /* 报错和"没人玩"是两回事,必须分开说,否则玩家长按着排查半天。
         * 副标题直接放微信返回的 errMsg/错误码 —— 之前只写"请稍后重试",
         * 等于什么信息都没给,线上排查全靠猜。 */
        msg = '好友战绩加载失败';
        msgColor = '#c0503f';
        msgSize = 24;
        subMsg = failText || '请稍后重试';
      } else {
        msg = tabMeta().empty;
      }

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = msgSize + 'px sans-serif';
      ctx.fillStyle = msgColor;
      /* 安全绘制:先按估算缩字号,再用 fillText 的 maxWidth 硬兜底。
       * maxWidth 由渲染引擎保证生效,不依赖 measureText 的准确性 ——
       * 这是最后一道保险,即使前面所有估算都错了,文字也不会超出该宽度。 */
      var avail = Math.max(40, viewW - 40);
      var mw = textWidth(msg, msgSize);
      if (mw > avail) {
        msgSize = Math.max(12, Math.floor(msgSize * avail / mw));
        ctx.font = msgSize + 'px sans-serif';
        mw = textWidth(msg, msgSize);
      }
      /* 估算宽度可能仍偏大/偏小,统一用 avail 做 maxWidth 上限 */
      var mdraw = Math.min(mw, avail);
      var my = viewH / 2 + (subMsg ? -22 : 0);
      ctx.fillText(msg, Math.max(20, (viewW - mdraw) / 2), my, avail);

      if (subMsg) {
        var subSize = 19;
        ctx.font = subSize + 'px sans-serif';
        ctx.fillStyle = '#9a9a9a';
        var sw = textWidth(subMsg, subSize);
        if (sw > avail) {
          subSize = Math.max(11, Math.floor(subSize * avail / sw));
          ctx.font = subSize + 'px sans-serif';
          sw = textWidth(subMsg, subSize);
        }
        var sdraw = Math.min(sw, avail);
        ctx.fillText(subMsg, Math.max(20, (viewW - sdraw) / 2), my + 38, avail);
      }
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
      /* 自己那一行用暖色底,方便一眼找到 */
      ctx.fillStyle = row.self ? '#fff8ec' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = row.self ? 'rgba(232,85,63,0.35)' : 'rgba(0,0,0,0.06)';
      ctx.lineWidth = row.self ? 2 : 1;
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

      /* 分数:0 分显示成「—」,避免一堆 0 分并列看不出差距 */
      var meta = tabMeta();
      ctx.textAlign = 'right';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillStyle = '#e8553f';
      var txt = row.score > 0
        ? ((meta.plus ? '+' : '') + row.score + meta.unit)
        : '—';
      ctx.fillText(txt, viewW - 32, ry + rowH / 2);
    }

    /* 好友数据没拉到、但至少画出了自己那一行:在底部压一条提示条。
     * 不写清楚的话,玩家会以为"好友榜只有我一个人"——
     * 那比空白更容易误解。带上 errMsg 便于排查授权问题。 */
    if (failed) {
      var bh = 40;
      var by = viewH - bh;
      ctx.fillStyle = 'rgba(192,80,63,0.92)';
      ctx.fillRect(0, by, viewW, bh);
      var note = '好友数据加载失败: ' + (failText || '未知错误');
      ctx.font = '17px sans-serif';
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      var nw = textWidth(note, 17);
      if (nw > viewW - 24) {
        var ns = (viewW - 24) / nw;
        ctx.font = Math.max(10, Math.floor(17 * ns)) + 'px sans-serif';
        nw = textWidth(note, Math.max(10, Math.floor(17 * ns)));
      }
      ctx.fillText(note, Math.max(12, (viewW - nw) / 2), by + bh / 2);
    }
  }

  function fetchFriends() {
    if (!wx.getFriendCloudStorage) {
      loading = false;
      failed = true;
      failText = '当前环境不支持 getFriendCloudStorage';
      draw();
      return;
    }
    loading = true;
    failed = false;
    failText = '';
    draw();
    wx.getFriendCloudStorage({
      keyList: ['best_win', 'total_prizes', 'daily_best'],
      success: function (res) {
        rawFriends = (res && res.data) || [];
        loading = false;
        failed = false;
        failText = '';
        if (visible) draw();
      },
      fail: function (err) {
        rawFriends = [];
        loading = false;
        /* 这里不吞掉错误:调不通(含未授权)要让玩家看到"加载失败",
         * 而不是一句"暂无好友成绩"让他以为真没人玩。
         * errMsg 要原样显示 —— "getFriendCloudStorage:fail auth deny"
         * 和 "fail -1" 指向完全不同的原因,看不到就没法修。 */
        failed = true;
        failText = (err && err.errMsg) ? String(err.errMsg) : '未知错误';
        if (visible) draw();
      }
    });
  }

  wx.onMessage(function (msg) {
    if (!msg || !msg.type) return;
    if (msg.type === 'showRank') {
      visible = true;
      activeTab = TABS[msg.tab] ? msg.tab : 'best_win';
      if (msg.w > 0) viewW = msg.w | 0;
      if (msg.h > 0) viewH = msg.h | 0;
      /* 主域传来的自己的成绩,失败态兜底用 */
      selfScore = msg.self || null;
      scrollY = 0;
      /* 每次打开都重新拉一次:玩家可能在别的设备上刚打完,
       * 缓存旧数据会让"我刚打的成绩怎么没上榜"变成常见的困惑。 */
      fetchFriends();
    } else if (msg.type === 'resize') {
      /* 主域按屏幕算出的贴图区域尺寸变了。
       * 必须跟着改画布尺寸,否则 drawImage 会把内容拉伸变形 ——
       * 宽高比不一致时表现为"字被压扁"。
       * 这里顺手把滚动位置夹回合法范围,避免缩高后停在越界位置。 */
      if (msg.w > 0) viewW = msg.w | 0;
      if (msg.h > 0) viewH = msg.h | 0;
      if (sharedCanvas.width !== viewW || sharedCanvas.height !== viewH) {
        sharedCanvas.width = viewW;
        sharedCanvas.height = viewH;
      }
      if (visible) draw();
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
