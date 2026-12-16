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
  var rowsCache = [];          /* 当前 tab 已解析并排序的行,滚动/缩放不重复计算 */
  var rowsDirty = true;
  var rowsDay = '';            /* 行缓存所属的本机日期;跨零点必须自动失效 */
  var avatarDrawPending = false;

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

  /* ================= 自己成绩的 read-max-write 协调器 =================
   * 主域只发完整快照,这里独占云 API。任意时刻最多一个读或写在途;
   * 在途期间收到新快照只记 dirty,结束后跟随一轮,绝不并发覆盖。 */
  var syncState = {
    desired: null,
    revision: 0,
    dirty: false,
    running: false,
    cycle: null,
    retries: 0,
    retryTimer: null,
    retryRevision: -1,
    confirmed: { best_win: 0, total_prizes: 0, daily_best: 0 },
    confirmedDailyKey: ''
  };
  var SYNC_MAX_RETRIES = 3;
  var SYNC_RETRY_BASE = 500;

  function hasOwn(obj, key) {
    return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
  }

  function cloudScore(value) {
    var n = Number(value);
    if (!isFinite(n) || n <= 0) return 0;
    return Math.floor(n);
  }

  function decodeDaily(raw) {
    var s = String(raw == null ? '' : raw);
    var bar = s.indexOf('|');
    if (bar < 0) return { stamp: '', score: 0 };
    return { stamp: s.slice(0, bar), score: cloudScore(s.slice(bar + 1)) };
  }

  function rollConfirmedDaily() {
    var today = todayKey();
    if (syncState.confirmedDailyKey !== today) {
      syncState.confirmedDailyKey = today;
      syncState.confirmed.daily_best = 0;
    }
    return today;
  }

  function normalizeSnapshot(self, dailyKey, hasDailyKey) {
    if (!self || typeof self !== 'object') return null;
    var daily = cloudScore(self.daily_best);
    var stamp = hasDailyKey ? String(dailyKey == null ? '' : dailyKey) : '';
    /* 老调用方没传日期时,只有这条消息明确带来的正每日分才可补今天;
     * 绝不能拿缓存 self 或 0 分创造一条新的当日云记录。 */
    if (!hasDailyKey && daily > 0 && hasOwn(self, 'daily_best')) stamp = todayKey();
    if (stamp !== todayKey()) {
      stamp = '';
      daily = 0;                         /* 过期每日分不属于今天,忽略 */
    }
    return {
      best_win: cloudScore(self.best_win),
      total_prizes: cloudScore(self.total_prizes),
      daily_best: daily,
      daily_key: stamp
    };
  }

  function mergeRemote(kvList) {
    var today = rollConfirmedDaily();
    var c = syncState.confirmed;
    c.best_win = Math.max(c.best_win, parseScore(kvList, 'best_win'));
    c.total_prizes = Math.max(c.total_prizes, parseScore(kvList, 'total_prizes'));
    for (var i = 0; kvList && i < kvList.length; i++) {
      if (kvList[i].key !== 'daily_best') continue;
      var daily = decodeDaily(kvList[i].value);
      if (daily.stamp === today) c.daily_best = Math.max(c.daily_best, daily.score);
      break;
    }
  }

  function buildWriteList(snapshot) {
    var list = [];
    var c = syncState.confirmed;
    if (snapshot.best_win > c.best_win) {
      list.push({ key: 'best_win', value: String(snapshot.best_win) });
    }
    if (snapshot.total_prizes > c.total_prizes) {
      list.push({ key: 'total_prizes', value: String(snapshot.total_prizes) });
    }
    /* 每日分永远不写 0;日期必须既是成绩来源日,也仍是今天。 */
    if (snapshot.daily_best > 0 && snapshot.daily_key === rollConfirmedDaily()
      && snapshot.daily_best > c.daily_best) {
      list.push({ key: 'daily_best', value: snapshot.daily_key + '|' + snapshot.daily_best });
    }
    return list;
  }

  function confirmWrite(list) {
    var today = rollConfirmedDaily();
    var c = syncState.confirmed;
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (item.key === 'daily_best') {
        var daily = decodeDaily(item.value);
        if (daily.stamp === today) c.daily_best = Math.max(c.daily_best, daily.score);
      } else if (item.key === 'best_win' || item.key === 'total_prizes') {
        c[item.key] = Math.max(c[item.key], cloudScore(item.value));
      }
    }
  }

  function scheduleSyncRetry() {
    if (syncState.retries >= SYNC_MAX_RETRIES || typeof setTimeout !== 'function') return;
    var revision = syncState.revision;
    var delay = SYNC_RETRY_BASE * Math.pow(2, syncState.retries);
    syncState.retries++;
    syncState.retryRevision = revision;
    syncState.retryTimer = setTimeout(function () {
      /* 即使环境没有 clearTimeout,版本号也能挡住旧 12 的延时重试,
       * 在新 30 已到达后不会再把旧 payload 写回去。 */
      if (syncState.revision !== revision || syncState.retryRevision !== revision) return;
      syncState.retryTimer = null;
      if (syncState.running) return;
      syncState.dirty = true;
      pumpScoreSync();
    }, delay);
  }

  function completeSyncCycle(cycle, ok) {
    if (syncState.cycle !== cycle) return;
    syncState.cycle = null;
    syncState.running = false;
    if (syncState.dirty) {
      /* 新快照优先于旧快照的失败重试;新一轮仍会重新读云端。 */
      syncState.retries = 0;
      pumpScoreSync();
      return;
    }
    if (ok) syncState.retries = 0;
    else scheduleSyncRetry();
  }

  function readForSync(cycle) {
    function readFailed() {
      if (syncState.cycle !== cycle || cycle.phase !== 'read') return;
      cycle.phase = 'done';
      completeSyncCycle(cycle, false);     /* 读失败:此处从不进入写 */
    }
    function readSucceeded(res) {
      if (syncState.cycle !== cycle || cycle.phase !== 'read') return;
      cycle.phase = 'read-done';
      mergeRemote((res && res.KVDataList) || []);
      if (cycle.revision !== syncState.revision) {
        completeSyncCycle(cycle, true);    /* 过期读结果只更新基准,不写旧快照 */
        return;
      }
      var list = buildWriteList(cycle.snapshot);
      if (!list.length) {
        completeSyncCycle(cycle, true);
        return;
      }
      cycle.phase = 'write';
      cycle.list = list;
      function writeFailed() {
        if (syncState.cycle !== cycle || cycle.phase !== 'write') return;
        cycle.phase = 'done';
        completeSyncCycle(cycle, false);   /* confirmed 保持读取时的值 */
      }
      function writeSucceeded() {
        if (syncState.cycle !== cycle || cycle.phase !== 'write') return;
        cycle.phase = 'done';
        confirmWrite(list);                /* 只有成功回调才推进 confirmed */
        completeSyncCycle(cycle, true);
      }
      try {
        wx.setUserCloudStorage({
          KVDataList: list,
          success: writeSucceeded,
          fail: writeFailed
        });
      } catch (e) { writeFailed(); }
    }
    try {
      wx.getUserCloudStorage({
        keyList: ['best_win', 'total_prizes', 'daily_best'],
        success: readSucceeded,
        fail: readFailed
      });
    } catch (e) { readFailed(); }
  }

  function pumpScoreSync() {
    if (syncState.running || !syncState.dirty || !syncState.desired) return;
    if (typeof wx.getUserCloudStorage !== 'function' || typeof wx.setUserCloudStorage !== 'function') {
      syncState.dirty = false;             /* 老 mock/基础库缺 API:安静 no-op */
      return;
    }
    var cycle = {
      revision: syncState.revision,
      snapshot: syncState.desired,
      phase: 'read',
      list: null
    };
    syncState.dirty = false;
    syncState.running = true;
    syncState.cycle = cycle;
    readForSync(cycle);
  }

  function queueScoreSync(self, dailyKey, hasDailyKey) {
    if (typeof wx.getUserCloudStorage !== 'function' || typeof wx.setUserCloudStorage !== 'function') return;
    var snapshot = normalizeSnapshot(self, dailyKey, hasDailyKey);
    if (!snapshot) return;
    rollConfirmedDaily();
    if (syncState.retryTimer != null && typeof clearTimeout === 'function') {
      clearTimeout(syncState.retryTimer);
    }
    syncState.retryTimer = null;
    syncState.retryRevision = -1;
    syncState.retries = 0;
    syncState.desired = snapshot;
    syncState.revision++;
    syncState.dirty = true;
    pumpScoreSync();
  }

  function scheduleAvatarDraw() {
    if (!visible || avatarDrawPending) return;
    avatarDrawPending = true;
    if (typeof setTimeout !== 'function') {
      avatarDrawPending = false;
      draw();
      return;
    }
    setTimeout(function () {
      avatarDrawPending = false;
      if (visible) draw();                 /* 同一批 onload 只补这一帧 */
    }, 0);
  }

  function loadAvatar(url) {
    if (!url || avatarCache[url] || !wx.createImage) return;
    var img = wx.createImage();
    avatarCache[url] = { img: img, ready: false };
    img.onload = function () {
      avatarCache[url].ready = true;
      scheduleAvatarDraw();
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

  function getRows() {
    var todayNow = todayKey();
    if (!rowsDirty && rowsDay === todayNow) return rowsCache;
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
    }
    /* 拉不到好友时,主域快照仍保证"我"不会从所有 tab 消失。
     * 若好友返回里已有 isSelf 行,主域的本地权威值要覆盖它 ——
     * 微信返回的自己的分数可能滞后,不能让旧缓存压过刚上传的快照。 */
    if (selfScore) {
      var mySc = selfScore[activeTab];
      if (mySc == null) mySc = 0;
      if (typeof mySc === 'string') mySc = parseDaily(mySc);
      /* 每日榜的旧快照跨零点后失效;行缓存跨天重建时也不能复用它。 */
      if (activeTab === 'daily_best' && selfScore.daily_key !== todayNow) mySc = 0;
      mySc = mySc | 0;
      if (mySc > 0) {
        var selfIdx = -1;
        for (i = 0; i < list.length; i++) {
          if (list[i].self) { selfIdx = i; break; }
        }
        if (selfIdx >= 0) {
          if (mySc > list[selfIdx].score) list[selfIdx].score = mySc;
        } else {
          list.push({
            nick: '我',
            avatar: '',
            score: mySc,
            self: true,
            openid: ''
          });
        }
      }
    }

    /* 分数相同按昵称排,保证名次稳定。 */
    list.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return String(a.nick) < String(b.nick) ? -1 : 1;
    });
    rowsCache = list;
    rowsDirty = false;
    rowsDay = todayNow;
    return rowsCache;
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

    var list = getRows();
    var i;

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
      if (row.avatar) loadAvatar(row.avatar);   /* 屏幕外的行不发起头像加载 */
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
  var friendFetching = false;  /* 好友请求在途时不再并发第二发,避免回包乱序 */

  function fetchFriends(force) {
    if (!wx.getFriendCloudStorage) {
      loading = false;
      failed = true;
      failText = '当前环境不支持 getFriendCloudStorage';
      draw();
      return;
    }
    if (friendFetching) {
      /* 慢请求尚未回来,重复打开只保留现有 loading 态/旧数据。 */
      if (visible) draw();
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
    friendFetching = true;
    loading = true;
    failed = false;
    failText = '';
    draw();
    function onFriendsOk(res) {
      if (!friendFetching) return;
      friendFetching = false;
      rawFriends = (res && res.data) || [];
      rowsDirty = true;
      loading = false;
      failed = false;
      failText = '';
      lastFetchFailed = false;
      if (visible) draw();
    }
    function onFriendsFail(err) {
      if (!friendFetching) return;
      friendFetching = false;
      /* 保留上一次成功的好友数据;失败只改变错误态,不能清空行缓存。 */
      loading = false;
      /* 这里不吞掉错误:调不通(含未授权)要让玩家看到"加载失败",
       * 而不是一句"暂无好友成绩"让他以为真没人玩。
       * errMsg 要原样显示 —— "getFriendCloudStorage:fail auth deny"
       * 和 "fail -1" 指向完全不同的原因,看不到就没法修。 */
      failed = true;
      lastFetchFailed = true;
      failText = (err && err.errMsg) ? String(err.errMsg)
        : ((err && err.message) ? String(err.message) : '未知错误');
      if (visible) draw();
    }
    try {
      wx.getFriendCloudStorage({
        keyList: ['best_win', 'total_prizes', 'daily_best'],
        success: onFriendsOk,
        fail: onFriendsFail
      });
    } catch (e) {
      onFriendsFail(e || { errMsg: 'getFriendCloudStorage threw' });
    }
  }

  wx.onMessage(function (msg) {
    if (!msg || !msg.type) return;
    if (msg.type === 'showRank') {
      visible = true;
      var nextTab = TABS[msg.tab] ? msg.tab : 'best_win';
      if (nextTab !== activeTab) {
        activeTab = nextTab;
        rowsDirty = true;
      }
      if (msg.w > 0) viewW = msg.w | 0;
      if (msg.h > 0) viewH = msg.h | 0;
      /* 消息没带 self 时保留旧兜底;带了才更新并顺手重试云同步。
       * 显示值同样先做日期/数值归一化,过期每日成绩不能伪装成今天。 */
      if (hasOwn(msg, 'self')) {
        selfScore = normalizeSnapshot(msg.self, msg.daily_key, hasOwn(msg, 'daily_key')) || null;
        rowsDirty = true;
        queueScoreSync(msg.self, msg.daily_key, hasOwn(msg, 'daily_key'));
      }
      scrollY = 0;
      /* tabOnly 无论好友为空、失败或正在加载都只重画,绝不补发好友请求。 */
      if (msg.tabOnly) draw();
      else fetchFriends();
    } else if (msg.type === 'syncScore') {
      /* 与榜单是否可见、好友请求是否成功完全解耦;同步成绩到达时若榜单
       * 正开着,自己那行也要立即刷新,不能等好友列表重新拉取。 */
      if (hasOwn(msg, 'self')) {
        selfScore = normalizeSnapshot(msg.self, msg.daily_key, hasOwn(msg, 'daily_key')) || null;
        rowsDirty = true;
        if (visible) draw();
      }
      queueScoreSync(msg.self, msg.daily_key, hasOwn(msg, 'daily_key'));
    } else if (msg.type === 'resize') {
      /* 主域按屏幕算出的贴图区域尺寸变了。
       * 必须跟着改画布尺寸,否则 drawImage 会把内容拉伸变形 ——
       * 宽高比不一致时表现为"字被压扁"。
       * 这里顺手把滚动位置夹回合法范围,避免缩高后停在越界位置。 */
      if (msg.w > 0) viewW = msg.w | 0;
      if (msg.h > 0) viewH = msg.h | 0;
      try {
        if (sharedCanvas.width !== viewW || sharedCanvas.height !== viewH) {
          sharedCanvas.width = viewW;
          sharedCanvas.height = viewH;
        }
      } catch (e) { }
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
