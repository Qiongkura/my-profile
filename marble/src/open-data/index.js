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
  /* 实际用到的画布区域(像素)。真机上画布尺寸改不动,只能按它的比例缩放,
   * 主域按这个矩形采样。draw() 里算出,主域用同一套公式,不需要额外消息。 */
  var usedW = 600;
  var usedH = 520;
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

  /* ================= 文字绘制:完全不用 textAlign / measureText =================
   *
   * 真机证据(两张截图对比):
   *   1. 错误提示从画布正中往右画、被裁 → 起点算成了 viewW/2
   *   2. 分数列整列消失 → 分数是用 textAlign='right' 画在 x=viewW-32 的,
   *      而真机上 textAlign 恒等于 'left',于是文字从 568 往外画,看不见
   *
   * 结论:微信开放数据域的共享画布上,textAlign 和 measureText 都不生效
   * (基础库对上下文状态的重置不一致,也不支持文本度量)。
   * 所以这里彻底不用这两个 API:
   *   - 宽度:按字符自己算(CJK 1.0em / 半角 0.6em)
   *   - 对齐:自己把 x 算成左起点
   * 唯一的例外是 fillText 的 maxWidth 参数,那个由渲染引擎保证生效。
   *
   * 顺带一提:全角中文正好是 1.0em 宽,不是 0.9 或 1.2 —— 之前按 1.2 估
   * 会把文字算宽 20%,居中后整体偏左,看起来也不对。 */
  function estimateWidth(text, size) {
    var w = 0;
    var s = String(text == null ? '' : text);
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      /* CJK 统一表意文字/全角标点:1.0em;其余(拉丁、数字、半角)约 0.6em */
      w += (c > 0x2e80 && c !== 0x2018 && c !== 0x2019 && c !== 0x201c && c !== 0x201d) ? 1 : 0.6;
    }
    return w * size;
  }

  /* 在任何情况下都不返回 NaN / 0 的宽度 */
  function textWidth(text, size) {
    var w = estimateWidth(text, size);
    if (!(w > 0)) w = size * 0.5;
    return w;
  }

  /* 左对齐画:直接给左起点 */
  function drawLeft(text, x, y, size, color, bold, maxW) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = (bold ? 'bold ' : '') + size + 'px sans-serif';
    ctx.fillStyle = color;
    var w = textWidth(text, size);
    var mw = maxW > 0 ? maxW : 0;
    if (mw > 0 && w > mw) {
      /* 超宽:先缩字号,再用 maxWidth 兜底 */
      var ns = Math.max(9, Math.floor(size * mw / w));
      ctx.font = (bold ? 'bold ' : '') + ns + 'px sans-serif';
      w = textWidth(text, ns);
      ctx.fillText(String(text), x, y, mw);
      return Math.min(w, mw);
    }
    ctx.fillText(String(text), x, y, mw > 0 ? mw : undefined);
    return w;
  }

  /* 居中画:自己算左起点,不依赖 textAlign='center' */
  function drawCenter(text, cx, y, size, color, bold, maxW) {
    var w = textWidth(text, size);
    if (w > cx * 2 - 20) w = cx * 2 - 20;      /* 不超出画布左右 10px */
    var x = Math.max(10, cx - w / 2);
    return drawLeft(text, x, y, size, color, bold, w);
  }

  /* 右对齐画:自己算左起点 = 右边界 - 文字宽 */
  function drawRight(text, rightX, y, size, color, bold) {
    var w = textWidth(text, size);
    var x = rightX - w;
    if (x < 10) x = 10;                        /* 太窄就退化为左对齐,不让它出界 */
    return drawLeft(text, x, y, size, color, bold, rightX - x);
  }

  function draw() {
    if (!ctx) return;
    /* ===== 尺寸:画布改不动,就按它的比例缩放排版 =====
     *
     * 1.2.10 的真机截图给出了决定性证据:右上角印出「画布402×874」。
     * 这说明主域要求的 600×520 根本没生效 —— 平台拒绝改共享画布尺寸,
     * 画布始终等于屏幕像素(402×874)。
     *
     * 后果有两层:
     *   1. 按 600 宽排版 → x 从 402 到 600 的内容全在画布外,被裁掉。
     *      分数列画在 x≈568,正好落在这个区间 —— 这就是"分数列消失"。
     *   2. 主域再把 402×874 拉伸进 600×520 → 横向 ×1.49、纵向 ×0.595,
     *      字就变得又矮又宽。
     *
     * 正确做法:承认画布尺寸不可改,把目标尺寸 600×520 等比缩放进画布
     * 实际能容纳的范围,用 setTransform 做一次整体缩放。这样:
     *   - 画面完全落在画布内,不会被裁
     *   - 主域只采样「用到的这块区域」,不会被拉伸
     * 用一个统一的 k,保证比例不变(不压扁)。 */
    var TW = viewW > 0 ? viewW : 600;      /* 目标逻辑尺寸 = 主域贴图框 */
    var TH = viewH > 0 ? viewH : 520;
    viewW = TW;
    viewH = TH;

    /* 先尝试把画布设成目标尺寸 —— 改得动最好,改不动也无所谓 */
    if (sharedCanvas.width !== TW || sharedCanvas.height !== TH) {
      try {
        sharedCanvas.width = TW;
        sharedCanvas.height = TH;
      } catch (e) { }
    }

    /* 读回真实尺寸:平台可能拒绝修改 */
    var AW = (sharedCanvas.width | 0) || TW;
    var AH = (sharedCanvas.height | 0) || TH;

    /* 等比缩放:取两个方向的较小值,保证整块目标区域都装得下。
     * 不取较大值 —— 那会让一个方向溢出被裁。 */
    var k = Math.min(AW / TW, AH / TH);
    if (!(k > 0) || !isFinite(k)) k = 1;

    usedW = Math.round(TW * k);
    usedH = Math.round(TH * k);

    /* 整体缩放 + 清屏(清屏用画布真实尺寸,避免残留) */
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, AW, AH);
      if (k !== 1) ctx.setTransform(k, 0, 0, k, 0, 0);
    } catch (e) {
      ctx.clearRect(0, 0, AW, AH);
    }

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

      /* 用 drawCenter:自己算左起点,完全不依赖 textAlign。
       * 真机上 textAlign 不生效,直接写 viewW/2 会让文字从中间往右画。 */
      var avail = Math.max(40, viewW - 40);
      var my = viewH / 2 + (subMsg ? -22 : 0);
      drawCenter(msg, viewW / 2, my, msgSize, msgColor, false, avail);

      if (subMsg) {
        drawCenter(subMsg, viewW / 2, my + 38, 19, '#9a9a9a', false, avail);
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

      /* 名次:原来是 textAlign='center' + x=44。真机上对齐不生效,
       * 文字从 44 往右画,位置就偏了。改成手动算左起点 = 44 - 半宽。 */
      var rankColor = i === 0 ? '#f5a623' : (i === 1 ? '#9aa5b1' : (i === 2 ? '#cd7f32' : '#9a9a9a'));
      var rankTxt = String(i + 1);
      drawLeft(rankTxt, Math.max(20, 44 - textWidth(rankTxt, 26) / 2), ry + rowH / 2, 26, rankColor, true);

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

      /* 昵称:左对齐,留出右侧分数列的空间(分数列占 viewW-32 往左约 110px) */
      var nick = row.nick.length > 9 ? row.nick.slice(0, 9) + '…' : row.nick;
      var nickMaxW = Math.max(60, viewW - 32 - 130 - 136);
      drawLeft(nick, 136, ry + rowH / 2, 22, '#3a3a3a', false, nickMaxW);

      /* 分数:0 分显示成「—」,避免一堆 0 分并列看不出差距。
       * 原来是 textAlign='right' + x=viewW-32 —— 真机对齐不生效,
       * 文字从 568 往右画,整列跑到画布外,所以玩家看到"分数列消失"。
       * drawRight 自己算左起点,不依赖对齐状态。 */
      var meta = tabMeta();
      var txt = row.score > 0
        ? ((meta.plus ? '+' : '') + row.score + meta.unit)
        : '—';
      drawRight(txt, viewW - 32, ry + rowH / 2, 26, '#e8553f', true);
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
      drawCenter(note, viewW / 2, by + bh / 2, 17, '#fff', false, viewW - 24);
    }
  }

  /* 拉取节流。
   *
   * 真机日志里出现过 `meet frequency limit, please slow down` —— 微信对这个
   * 接口有频率限制。之前每次 showRank 都无条件拉一次,而主域在"打开排行榜"
   * 和"切换 tab"时都会发 showRank,反复切 tab 就很容易撞上限流,表现为
   * 榜单变成"加载失败"。
   *
   * 现在:
   *   - 5 秒内不重复请求(切 tab、反复开关都用缓存)
   *   - 失败后 8 秒内不再重试(避免限流时越试越糟)
   *   - 显式 refresh 可绕过(留给"下拉刷新"这类用户主动操作) */
  var FETCH_MIN_GAP = 5000;
  var FETCH_FAIL_GAP = 8000;
  var lastFetchAt = 0;
  var lastFetchFailed = false;

  function fetchFriends(force) {
    if (!wx.getFriendCloudStorage) {
      loading = false;
      failed = true;
      failText = '当前环境不支持 getFriendCloudStorage';
      draw();
      return;
    }
    var now = Date.now();
    if (!force && lastFetchAt > 0) {
      var gap = lastFetchFailed ? FETCH_FAIL_GAP : FETCH_MIN_GAP;
      if (now - lastFetchAt < gap) {
        /* 还在冷却期:直接用手里的数据重画,不发请求 */
        loading = false;
        if (visible) draw();
        return;
      }
    }
    lastFetchAt = now;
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
        lastFetchFailed = false;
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
        lastFetchFailed = true;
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
      /* 只有"真正打开榜单"才重新拉。切 tab(msg.tabOnly)只重画,不发请求 ——
       * 否则来回点三个 tab 就能把接口打到限流(真机报过 meet frequency limit)。
       * fetchFriends 内部还有 5 秒节流兜底。 */
      if (msg.tabOnly && rawFriends.length) {
        if (visible) draw();
      } else {
        fetchFriends();
      }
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
