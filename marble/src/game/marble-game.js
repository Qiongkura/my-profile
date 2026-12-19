/* 弹弹弹珠吧 - 游戏主逻辑 (命名空间: MG.Game)
 * 复刻玻璃珠游艺机:
 *   - 右下角先选投入弹珠数(1~5 颗)= 选倍率 ×2~×6,投入越多亮灯的洞越少
 *   - 按住蓄力,松手把弹珠从右下角往上弹,冲过顶部导弧拐入斜面场地
 *   - 力度太小弹珠滚回来,退还投入;从亮灯的洞滑落 = 中奖,赢回 投入×倍率 颗
 *   - ×6 中奖送礼品卡,每次中奖送玩具球;弹珠库见底本局结束
 * 状态机: menu / help / play / pause / result
 */
(function (root) {
  'use strict';
  var MG = root.MG || (root.MG = {});
  var CFG = MG.config;
  var U = MG.util;
  var C = CFG.colors;

  /* 演示与每日挑战共用固定玩法步长。演示要保证轨迹与预演一致,
   * 每日挑战要保证相同输入不随设备帧率改变结果;普通模式仍使用真实 dt。 */
  var DEMO_DT = 1 / 60;
  /* 单帧最多补几步:真机偶发卡顿(切后台/系统弹窗)时不要把积压时间一次性追完,
   * 否则画面会突然跳一大段。3 步 = 50ms,足够吸收正常抖动。 */
  var DEMO_MAX_STEPS = 3;

  function Game(platform) {
    var self = this;
    this.platform = platform;
    this.ctx = platform.canvas.getContext('2d');

    /* 存档 */
    this.muted = !!platform.storage.get('mm_mute', false);
    MG.audio.init(platform);
    MG.audio.setMuted(this.muted);
    this.prizeBallsTotal = platform.storage.get('mm_prizes', 0) | 0;
    this.giftCardsTotal = platform.storage.get('mm_cards', 0) | 0;
    this.bestWin = platform.storage.get('mm_bestwin', 0) | 0;
    this.totalLaunches = platform.storage.get('mm_total_launches', 0) | 0;
    this.totalWins = platform.storage.get('mm_total_wins', 0) | 0;
    this.bestStreak = platform.storage.get('mm_best_streak', 0) | 0;
    this.dailyBest = platform.storage.get('mm_daily_best', 0) | 0;
    this.dailyBestKey = platform.storage.get('mm_daily_best_key', '');
    this.dailyNewRecord = false;
    this.songIdx = platform.storage.get('mm_song', 0) | 0;
    if (MG.collection) MG.collection.init(platform, this.prizeBallsTotal);

    /* 双声道音量:音效 / 音乐各自独立(旧 mm_vol 迁移为两者初值) */
    var legacyVol = Math.max(0, Math.min(1, platform.storage.get('mm_vol', 0.8)));
    this.volSfx = Math.max(0, Math.min(1, platform.storage.get('mm_vol_sfx', legacyVol)));
    this.volMusic = Math.max(0, Math.min(1, platform.storage.get('mm_vol_music', legacyVol)));
    MG.music.init(platform);
    MG.music.setMuted(this.muted);
    MG.music.setVolume(this.volMusic);
    MG.audio.setVolume(this.volSfx);
    MG.music.setSong(this.songIdx);

    /* 视口 */
    this.view = { scale: 1, offX: 0, offY: 0, W: CFG.DESIGN_W, H: 1500 };
    this.computeView();

    /* 状态 */
    this.state = 'menu';
    this.mode = 'normal';       /* 'normal' 常规对局 / 'daily' 每日挑战 */
    this.dailyKey = '';         /* 当前每日挑战绑定的日期,防止跨零点换棋盘 */
    this.dailyShots = -1;       /* 每日挑战剩余发数;普通对局为 -1 */
    this.runEarned = 0;         /* 本局累计赢到的弹珠(含连中奖励) */
    this.bestShot = null;       /* 本局最精彩的一球(轨迹回放用) */
    this.stateT = 0;
    this.time = 0;
    this.bank = 0;
    this.selIdx = 0;
    this.launched = 0;
    this.wins = 0;
    this.streak = 0;
    this.maxWin = 0;
    this.prizeBalls = 0;
    this.giftCards = 0;
    this.tierPopT = 0;
    this.newRecord = false;
    this.roundEnded = false;
    this.revivedThisRound = false;
    this.roundNewItems = [];
    this.lastEarned = 0;
    this.skinIdx = 0;
    this.endTimer = -1;
    this.launcherCool = 0;
    this.launcherPulse = 0;
    this.charging = false;
    this.chargeT = 0;
    this.sliderArmed = false;
    this._press = null;
    this._chargeKey = null;
    this._dragPower = null;
    this._pendingSidebarBonus = false;
    this.rankTab = 'best_win';
    /* 一局的游戏来源在开局时锁存。菜单里的 demoMode 只决定下一局,
     * 不能在演示结束后关掉开关,就把同一局的奖励写成正式成绩。 */
    this.runIsDemo = false;
    this.bestWinAtRunStart = this.bestWin;
    this._dailyRng = null;
    this._fixedAcc = 0;
    this._rankBox = null;
    this._rankDragY = null;
    /* 排行榜贴图区域的实际尺寸(由 renderRank 写入,openRank/resize 使用)。
     * 不能写死 600×520 —— boxH 随屏幕高度变化,宽高比不一致会导致
     * 共享画布被 drawImage 拉伸,文字看起来"被压扁"。 */
    this._rankW = 0;
    this._rankH = 0;
    this.frameButtons = [];
    this.fx = MG.fx.create();
    this.bg = null;
    this._segSprites = {};

    /* 预先绑定高频 UI 回调,避免每帧重复产生函数闭包 */
    this._onToggleMute = function () { self.toggleMute(); };
    this._onCycleMusic = function () { self.cycleMusic(); };
    this._onBackHome = function () { self.backToMenu(); };
    this._onPause = function () {
      self.state = 'pause'; self.stateT = 0; self.cancelInput();
      /* 暂停先落盘:暂停页是最可能"直接杀进程"的地方 */
      self.persistProgress();
      MG.music.pause();
    };
    this._onResume = function () { self.state = 'play'; self.stateT = 0; MG.music.play(); };
    this._onStartGame = function () { self.startGame(); };
    this._onStartDaily = function () { self.startDaily(); };
    this._onReplayShot = function () { self.state = 'replay'; self.stateT = 0; self.replayT = 0; self.replayDone = false; MG.audio.play('click'); };
    this._onReplayDone = function () {
      if (!self.replayDone) {
        /* 第一次点「跳过」= 直接播完,让玩家看到终局画面再决定要不要走;
         * 第二次才回结算。这样既不会锁住玩家,也不会一点就走掉看不到结果。 */
        self.replayDone = true;
        self.replayT = 1;
      } else {
        self.state = 'result';
        self.stateT = 0;
        MG.audio.play('click');
      }
    };
    this._onRestart = function () { self.restartRound(); };
    this._onOpenHelp = function () { self.state = 'help'; self.stateT = 0; MG.audio.play('click'); };
    this._onOpenCollection = function () { self.state = 'collection'; self.stateT = 0; MG.audio.play('click'); };
    this._onOpenRank = function () { self.openRank(); };
    this._onCloseSubmenu = function () { self.closeSubmenu(); };
    this._onCloseHelp = this._onCloseSubmenu;
    this._onToggleTheme = function () { self.cycleTheme(); };
    this._onDemo = function () { self.toggleDemo(); };
    this._onSidebar = function () { self.platform.addToSidebar(); };
    this._onShare = function () {
      self.platform.captureShareCard();
      self.platform.share('我在「弹弹弹珠吧」中了 ' + self.wins + ' 次,最大单次赢 ' + U.fmt(self.maxWin) + ' 颗弹珠!');
    };
    this._onRevive = function () { self.reviveRound(); };
    this._onEquipAuto = function () { self.equipCollectible('auto'); };
    this._onRankTabBest = function () { self.setRankTab('best_win'); };
    this._onRankTabPrizes = function () { self.setRankTab('total_prizes'); };
    this._onRankTabDaily = function () { self.setRankTab('daily_best'); };

    this._colItemCbs = {};
    if (MG.collection) {
      var colItems = MG.collection.items();
      for (var ci = 0; ci < colItems.length; ci++) {
        (function (id) {
          self._colItemCbs[id] = function () { self.equipCollectible(id); };
        })(colItems[ci].id);
      }
    }
    this._themePickCbs = {};
    var metas = CFG.themeMeta || [];
    for (var mi = 0; mi < metas.length; mi++) {
      (function (id) {
        self._themePickCbs[id] = function () { self.unlockOrSwitchTheme(id); };
      })(metas[mi].id);
    }
    this._tierCbs = [];
    for (var ti = 0; ti < CFG.tiers.length; ti++) {
      (function (idx) {
        self._tierCbs.push(function () { self.selectTier(idx); });
      })(ti);
    }

    /* 主题:极简(默认)/ 复古街机 / 霓虹夜市 / 薄荷汽水 */
    var savedTheme = platform.storage.get('mm_theme', 'min');
    if (!CFG.palettes[savedTheme] || (MG.collection && !MG.collection.isThemeUnlocked(savedTheme))) {
      savedTheme = 'min';
    }
    this.theme = savedTheme;
    CFG.setTheme(this.theme);

    this.buildBoard(0);

    /* 输入 */
    platform.onTouch('down', function (pt) { self.handleDown(pt); });
    platform.onTouch('move', function (pt) {
      if (self.sliderArmed) {
        var p = self.toLogical(pt.x, pt.y);
        self.setChannelVolume(self.sliderArmed, p.x);
      } else if (self._rankDragY != null && self.state === 'rank' && self.platform.name === 'wechat') {
        var p2 = self.toLogical(pt.x, pt.y);
        var dy = self._rankDragY - p2.y;
        self._rankDragY = p2.y;
        if (Math.abs(dy) >= 2) self.platform.postOpenData({ type: 'scroll', dy: dy });
      } else {
        self.handleMove(pt);
      }
    });
    platform.onTouch('up', function (pt) { self.handleUp(pt); });
    platform.onTouch('cancel', function () { self.cancelInput(); });

    /* 前后台生命周期与音频打断恢复 */
    if (platform.onLifecycle) {
      platform.onLifecycle(
        function () {
          self.cancelInput();
          MG.music.suspend();
          /* 切后台再保存一次权威进度。奖励在中奖时已入账,
           * 这里不能重复叠加整局计数。 */
          self.persistProgress();
        },
        function () {
          self._last = 0;
          if (self.state !== 'pause') MG.music.resumeIfNeeded();
        }
      );
    }

    /* 抖音侧边栏复访奖励 */
    if (platform.onSidebarRevisit) {
      platform.onSidebarRevisit(function () {
        self._pendingSidebarBonus = true;
        if (self.state === 'play') self.grantSidebarBonus();
      });
    }

    /* 被动转发 & 朋友圈文案与截图 */
    if (platform.setShareProvider) {
      platform.setShareProvider(function () {
        var colN = MG.collection ? MG.collection.unlockedCount() : 0;
        var title = self.bestWin > 0
          ? ('我在「弹弹弹珠吧」最高赢过 ' + U.fmt(self.bestWin) + ' 颗弹珠，已收 ' + colN + '/12 款玻璃珠！')
          : '童年校门口的玻璃弹珠机，按住蓄力比比手气！';
        return { title: title, imageUrl: self.platform._shareImg || '' };
      });
    }

    /* 浏览器端键盘快捷键 */
    if (platform.onKey) {
      platform.onKey(function (msg) { self.handleKey(msg); });
    }

    platform.onResize(function () {
      /* 每日局的物理场地固定,resize 只改变显示比例。保留世界、在飞弹珠、
       * 亮灯、投入和已发次数,不能把一次 resize 变成一次额外发球。 */
      if (self.mode === 'daily' && self.state !== 'menu') {
        self.computeView();
        self._segSprites = {};
        self.buildBg();
        return;
      }
      /* 普通模式暂时保留原有重建策略,不在稳定性版本里迁移世界坐标。 */
      if (self.world && self.world.balls.length > 0) {
        for (var bi = 0; bi < self.world.balls.length; bi++) {
          var mb = self.world.balls[bi];
          if (!mb.dead) self.bank += (mb.bet || 1);
        }
      }
      self.computeView();
      self._segSprites = {};
      self.buildBoard(self.round || 0);
      if (self.state === 'play' || self.state === 'pause' || self.state === 'result') {
        self.applyLit(true);
      }
    });

    /* 启动时补报一次全量成绩。
     * 只在 endRound 上报会有两个缺口:
     *   1. 老版本玩家升级后,历史最好成绩永远进不了榜(他没重新打出更好的)
     *   2. 中途退出的人一次都不上报,好友看到的榜里干脆没有他
     * 这里把本地存档里的历史值同步一次。syncAllScores 内部会先读云端既有值
     * 取较大者,所以在另一台机器上不会把好成绩打回去;
     * 每日成绩只有"是今天的"才补报,否则会把昨天的分挂到今天的榜上。 */
    if (platform.syncAllScores) {
      var startupDaily = this.dailyBestKey === U.todayKey() ? this.dailyBest : 0;
      platform.syncAllScores(this.bestWin, this.prizeBallsTotal, startupDaily,
        startupDaily > 0 ? this.dailyBestKey : '');
    }
  }

  /* ================= 视口 ================= */

  Game.prototype.computeView = function () {
    var p = this.platform;
    var safe = p.safeTop || 0;
    var availH = Math.max(400, p.cssH - safe);
    var H = this.mode === 'daily'
      ? ((CFG.daily && CFG.daily.designH) || 1334)
      : U.clamp(CFG.DESIGN_W * availH / p.cssW, CFG.H_MIN, CFG.H_MAX);
    var scale = Math.min(p.cssW / CFG.DESIGN_W, availH / H);
    this.view.W = CFG.DESIGN_W;
    this.view.H = H;
    this.view.scale = scale;
    this.view.offX = (p.cssW - CFG.DESIGN_W * scale) / 2;
    this.view.offY = safe + (availH - H * scale) / 2;
    this.iconRowY = 42;
    if (p.capsuleY) {
      this.iconRowY = U.clamp((p.capsuleY + (p.iconRowAdjCss || 0) - this.view.offY) / scale, 8, 96);
    }
  };

  Game.prototype.toLogical = function (cx, cy) {
    return {
      x: (cx - this.view.offX) / this.view.scale,
      y: (cy - this.view.offY) / this.view.scale
    };
  };

  /* ================= 关卡构建 ================= */

  Game.prototype.buildBoard = function (round) {
    /* 棋盘种子:
     *   主菜单(round 0)= 固定种子,空棋盘
     *   每日挑战 = 由日期字符串散列而来,同一天所有人、所有重置都是同一张棋盘
     *   常规对局 = 按轮次递推,重开一局就换新棋盘 */
    var seed;
    if (round <= 0) seed = 20260101;
    else if (this.mode === 'daily') seed = dailySeed(this.dailyKey || todayKey());
    else seed = (round * 2654435761) >>> 0;
    var rng = U.mulberry32(seed);
    this.round = round;
    this.board = MG.board.build(round, this.view.W, this.view.H, rng);
    /* 棋盘一换,旧的演示参数表就作废(洞的位置/几何全变了)。
     * 这里直接清掉,而不是靠 round 比对 —— onResize 会在 round 不变的情况下
     * 重建棋盘,只比 round 会让表陈旧,演示模式就会打偏。 */
    this._demoTable = null;
    this._demoTables = null;

    this.world = createWorld();
    var i;
    for (i = 0; i < this.board.pegs.length; i++) {
      var peg = this.board.pegs[i];
      peg.kind = 'peg'; peg.e = 0.36;
      this.world.addCircle(peg);
    }
    for (i = 0; i < this.board.bumpers.length; i++) {
      var bumper = this.board.bumpers[i];
      bumper.e = 0.58;
      this.world.addCircle(bumper);
    }
    for (i = 0; i < this.board.dividers.length; i++) this.world.addSeg(this.board.dividers[i]);
    for (i = 0; i < this.board.walls.length; i++) this.world.addSeg(this.board.walls[i]);

    var self = this;
    this.world.onEvent = function (e) { self.onWorldEvent(e); };

    this.endTimer = -1;
    this.launcherCool = 0;
    this.launcherPulse = 0;
    this._readyBall = null;
    this._strike = null;
    this._recoil = 0;
    this.cancelInput();
    this.buildBg();

    /* 演示模式:棋盘建好后立刻把参数表算出来。
     * 建表约 40~90ms,放在这里(开局/重开/resize 的转场时刻)而不是等第一发
     * 松手时才做 —— 后者会让"每局第一发"卡一下,和刚修掉的换档卡顿同源。
     * round === 0 是主菜单的空棋盘,建了也用不上,跳过。 */
    if (this.runIsDemo && round > 0) this._buildDemoTable();
  };

  /* ================= 流程 ================= */

  /* 日期键统一用 MG.util.todayKey(每日挑战的棋盘种子、每日补给、侧边栏复访
   * 三处都按它判"是不是新的一天"),这里只留一个别名方便调用。 */
  var todayKey = U.todayKey;

  /* 日期字符串 → 32 位种子(FNV-1a)。
   * 不用 round*2654435761 那种乘法散列:日期的相邻天只差 1,乘法散列的
   * 低位在斜坡上会呈现出"隔天棋盘很像"的相关性,玩家会觉得每天都一样。 */
  function dailySeed(key) {
    var h = 0x811c9dc5;
    for (var i = 0; i < key.length; i++) {
      h ^= key.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  Game.prototype.grantSidebarBonus = function () {
    if (!this._pendingSidebarBonus) return;
    /* 每日挑战和演示局都不发复访补给:
     * 每日挑战要保证固定起始珠数/公平性;演示局整局不写任何存档。
     * 不消费 pending,留到下一局正式常规对局再发放,复访奖励不丢失。 */
    if (this.runIsDemo || this.mode === 'daily') return;
    this._pendingSidebarBonus = false;
    var today = todayKey();
    if (this.platform.storage.get('mm_sidebar_date', '') === today) return;
    this.platform.storage.set('mm_sidebar_date', today);
    this.bank += 10;
    MG.audio.play('star');
    this.fxLabel(this.view.W / 2, this.board.floorY - 210, '侧边栏复访 +10颗!', { size: 26, color: '#ffd166', life: 1.5 });
  };

  Game.prototype.applyStartBonuses = function () {
    /* 演示模式跳过补给:避免消耗当日首局/复访标记,也避免把奖励算进演示成绩。
     * 每日挑战也跳过:棋盘和发数都是固定的,补珠会直接改写当天最好成绩,
     * 让"今天谁打得更好"变成"谁先领了补给"。 */
    if (this.runIsDemo || this.mode === 'daily') return;
    var today = todayKey();
    if (this.platform.storage.get('mm_daily_date', '') !== today) {
      this.platform.storage.set('mm_daily_date', today);
      this.bank += 5;
      MG.audio.play('star');
      this.fxLabel(this.view.W / 2, this.board.floorY - 165, '每日首局幸运补给 +5颗!', { size: 25, color: '#ffd166', life: 1.5 });
    }
    this.grantSidebarBonus();
  };

  /* 开一局。normal 与 daily 只在"棋盘种子 / 初始珠子 / 结束条件 / 是否落盘"
   * 上不同,其余流程完全共用,所以收成一个入口,避免两份几乎相同的代码各自漂移。
   *
   * round 的用途只有两个:常规对局的棋盘种子,以及每日挑战里恒为 1
   * (种子走日期分支,与 round 无关)。 */
  Game.prototype.beginRun = function (mode, round) {
    MG.music.play();
    this.mode = mode === 'daily' ? 'daily' : 'normal';
    this.runIsDemo = !!this.demoMode;
    this.bestWinAtRunStart = this.bestWin;
    this._fixedAcc = 0;
    this._dailyRng = null;
    if (this.mode === 'daily') {
      /* 日期在一次挑战内锁死:跨零点继续玩不会中途换棋盘 */
      this.dailyKey = todayKey();
      var dCfg = CFG.daily || {};
      this.bank = dCfg.startBank || 20;
      this.dailyShots = dCfg.shots || 20;
      this.dailyBest = this.platform.storage.get('mm_daily_best', 0) | 0;
      this.dailyBestKey = this.platform.storage.get('mm_daily_best_key', '');
      /* 棋盘 RNG 与玩法 RNG 分流:钉子数量/几何消费多少随机数,
       * 都不能改变亮灯顺序和发射抖动。 */
      this._dailyRng = U.mulberry32((dailySeed(this.dailyKey) ^ 0x9e3779b9) >>> 0);
    } else {
      this.dailyKey = '';
      this.bank = CFG.startBank;
      this.dailyShots = -1;
    }
    /* 每日局先切到固定逻辑场地,再构建棋盘。普通局保持原自适应高度。 */
    this.computeView();
    this.selIdx = 0;
    this.launched = 0;
    this.wins = 0;
    this.streak = 0;
    this.maxWin = 0;
    this.runEarned = 0;
    this.bestShot = null;
    this.dailyNewRecord = false;
    this.newRecord = false;
    this.prizeBalls = 0;
    this.giftCards = 0;
    this.roundEnded = false;
    this.revivedThisRound = false;
    this.roundNewItems = [];
    this.buildBoard(round || 1);
    this.applyLit(true);
    this.state = 'play';
    this.stateT = 0;
    this.applyStartBonuses();
    MG.audio.play('click');
  };

  Game.prototype.startGame = function () {
    this.beginRun('normal', 1);
  };

  Game.prototype.startDaily = function () {
    this.beginRun('daily', 1);
    this.fxLabel(this.view.W / 2, this.board.floorY - 210,
      '每日挑战 · ' + this.dailyShots + ' 发比手气', { size: 24, color: '#ffd166', life: 2.0 });
  };

  Game.prototype.restartRound = function () {
    if (this.mode === 'daily') {
      /* 每日挑战重开:同一天的棋盘是同一张(种子按日期),只重置发数与珠子 */
      this.beginRun('daily', 1);
      return;
    }
    /* 常规对局:换一张新棋盘 */
    this.beginRun('normal', (this.round || 0) + 1);
  };

  Game.prototype.backToMenu = function () {
    this.cancelInput();
    /* 回主菜单前落盘:这是"中途退出"的主要路径,不存就白打了 */
    this.persistProgress();
    this.platform.postOpenData && this.platform.postOpenData({ type: 'hide' });
    this.state = 'menu';
    this.stateT = 0;
    /* 回主菜单即退出当前玩法:mode 不重置的话,主菜单的 buildBoard(0) 仍会
     * 按 daily 分支算种子,而且再点「开始游戏」以外的东西时状态会混淆。 */
    this.mode = 'normal';
    this.dailyKey = '';
    this.dailyShots = -1;
    this._dailyRng = null;
    /* 退出当前玩法后清空局内指标。尤其不能让每日局的 maxWin 留到菜单,
     * 否则回菜单后切后台再次 persist 会把它误写成生涯最大单次纪录。 */
    this.maxWin = 0;
    this.runEarned = 0;
    this.lastEarned = 0;
    this.newRecord = false;
    this.dailyNewRecord = false;
    this.prizeBalls = 0;
    this.giftCards = 0;
    this.wins = 0;
    this.streak = 0;
    this.bestShot = null;
    this.roundNewItems = [];
    this.runIsDemo = false;
    this.chargeT = 0;
    this.computeView();
    this.buildBoard(0);
    MG.audio.play('click');
  };

  Game.prototype.openRank = function () {
    this.state = 'rank';
    this.stateT = 0;
    this._rankDragY = null;
    if (this.platform.name === 'wechat') {
      /* 不要在这里拦授权。
       * 实测(真机截图):wx.authorize 申请 scope.WxFriendInteraction 时
       * 既没有弹窗也没有留下任何权限记录,getSetting 里也没有这一项 ——
       * 它在这个环境根本不生效。之前按"未授权就不拉"处理,
       * 结果把本来能用的榜单整个挡掉了。
       *
       * 正确做法是直接拉:能拿到就拿到,拿不到由开放数据域
       * 画出"加载失败",而不是主域凭空猜"没授权"。
       * 顺带非阻塞试一次授权:在真的支持这个 scope 的基础库上它会弹窗,
       * 失败也不影响下面的拉取。 */
      if (this.platform.ensureFriendAuth && !this._authTried) {
        this._authTried = true;
        this.platform.ensureFriendAuth();
      }
      /* 把自己的成绩一并送过去。
       * 开放数据域在 getFriendCloudStorage 失败时手里什么都没有,只能画一句
       * "加载失败" —— 玩家看到的是一片空白,以为游戏坏了。
       * 带上自己的成绩后,至少能画出"我"这一行,榜单不至于全空,
       * 也顺便证明了上报链路本身是通的。 */
      var dbToday = (this.dailyBestKey === U.todayKey()) ? this.dailyBest : 0;
      /* 尺寸用 renderRank 上一次算出来的真实贴图区域,而不是写死的 600×520。
       * 写死会让共享画布的宽高比和画框不一致,drawImage 拉伸后文字被压扁。
       * 首次打开时 _rankW 还没值,先用 600×520 占位 —— 紧接着 renderRank
       * 会算出来并通过 resize 消息纠正,玩家看不到中间态。 */
      this.platform.postOpenData({
        type: 'showRank', tab: this.rankTab,
        w: this._rankW || 600, h: this._rankH || 520,
        self: {
          best_win: this.bestWin | 0,
          total_prizes: this.prizeBallsTotal | 0,
          daily_best: dbToday | 0
        },
        daily_key: dbToday > 0 ? this.dailyBestKey : ''
      });
    }
    MG.audio.play('click');
  };

  Game.prototype.setRankTab = function (tab) {
    if (tab !== 'best_win' && tab !== 'total_prizes' && tab !== 'daily_best') tab = 'best_win';
    if (this.rankTab === tab) return;
    this.rankTab = tab;
    if (this.platform.name === 'wechat') {
      /* tabOnly:切 tab 只换视角,数据没变 —— 让开放数据域重画即可。
       * 之前这里也发完整 showRank,导致每点一次 tab 就拉一次好友数据,
       * 来回切几下就撞上微信的频率限制(真机报过 meet frequency limit)。
       * 尺寸用已经算好的真实值,别再写死 600×520。 */
      this.platform.postOpenData({
        type: 'showRank', tab: tab, tabOnly: true,
        w: this._rankW || 600, h: this._rankH || 520
      });
    }
    MG.audio.play('click');
  };

  Game.prototype.closeSubmenu = function () {
    if (this.state === 'rank' && this.platform.postOpenData) {
      this.platform.postOpenData({ type: 'hide' });
    }
    this._rankDragY = null;
    this.state = 'menu';
    this.stateT = 0;
    MG.audio.play('click');
  };

  Game.prototype.equipCollectible = function (id) {
    if (!MG.collection) return;
    if (id !== 'auto' && MG.collection.getEquippedId() === id) id = 'auto';
    if (MG.collection.setEquipped(id)) {
      MG.audio.play('click');
    }
  };

  Game.prototype.unlockOrSwitchTheme = function (id) {
    if (!MG.collection) { this.setTheme(id); return; }
    if (MG.collection.isThemeUnlocked(id)) {
      this.setTheme(id);
      MG.audio.play('click');
      return;
    }
    var cost = CFG.themeCost || 3;
    if (this.giftCardsTotal >= cost) {
      this.giftCardsTotal -= cost;
      this.platform.storage.set('mm_cards', this.giftCardsTotal);
      MG.collection.unlockTheme(id);
      this.setTheme(id);
      MG.audio.play('star');
      this.fxLabel(this.view.W / 2, 160, '解锁新机台主题: ' + this.themeLabel() + '!', { size: 24, color: '#ffd166', life: 1.5 });
    } else {
      MG.audio.play('click');
      this.fxLabel(this.view.W / 2, 160, '还差 ' + (cost - this.giftCardsTotal) + ' 张礼品卡 (×6中奖可得)', { size: 22, color: '#fff8ea', life: 1.3 });
    }
  };

  /* ================= 演示模式(录屏用) =================
   * 开启后:每发从"当前亮灯洞"里挑一个,用预计算表反解出能自然落进它的发射参数。
   * 亮灯布局全程不动,弹珠全程走真实物理 —— 观感与普通对局无法区分。
   * 隔离:整局成绩不落盘、不上传排行榜、不计入图鉴解锁,退出即丢弃。
   * 入口在主页按钮区底部,不进入常规玩家的视线路径。 */
  Game.prototype.toggleDemo = function () {
    /* 开关只属于菜单;一局的来源由 beginRun 锁存,不能中途改写。 */
    if (this.state !== 'menu') {
      this.fxLabel(this.view.W / 2, 200, '返回主界面后可切换演示模式',
        { size: 22, color: '#fff8ea', life: 1.4 });
      return;
    }
    this.demoMode = !this.demoMode;
    this._demoTarget = null;
    this._fixedAcc = 0;
    this._demoTable = null;
    this._demoTables = null;
    MG.audio.play('click');
    this.fxLabel(this.view.W / 2, 200,
      this.demoMode ? '演示模式已开启(成绩不计入存档与排行)' : '演示模式已关闭', {
        size: 22, color: this.demoMode ? '#8affb0' : '#fff8ea', life: 1.6
      });
  };

  Game.prototype.cycleTheme = function () {
    var metas = CFG.themeMeta || [{ id: 'min' }, { id: 'arcade' }];
    var unlocked = [];
    for (var i = 0; i < metas.length; i++) {
      if (!MG.collection || MG.collection.isThemeUnlocked(metas[i].id)) unlocked.push(metas[i].id);
    }
    if (!unlocked.length) unlocked = ['min'];
    var cur = unlocked.indexOf(this.theme);
    var nextId = unlocked[(cur + 1) % unlocked.length];
    this.setTheme(nextId);
    MG.audio.play('click');
  };

  Game.prototype.canReviveWithAd = function () {
    var ads = CFG.ads || {};
    var unitId = this.platform.name === 'wechat' ? ads.wxUnitId : (this.platform.name === 'douyin' ? ads.dyUnitId : '');
    return this.platform.hasRewardedAd ? this.platform.hasRewardedAd(unitId) : false;
  };

  Game.prototype.reviveRound = function () {
    if (this.revivedThisRound) return;
    var self = this;
    var ads = CFG.ads || { wxUnitId: '', dyUnitId: '', reviveBalls: 12 };
    var reviveN = ads.reviveBalls || 12;
    var unitId = this.platform.name === 'wechat' ? ads.wxUnitId : (this.platform.name === 'douyin' ? ads.dyUnitId : '');

    function grantRevive() {
      self.revivedThisRound = true;
      self.roundEnded = false;
      self.bank += reviveN;
      self.clampTier();
      self.applyLit(true);
      self.state = 'play';
      self.stateT = 0;
      MG.music.play();
      MG.audio.play('star');
      self.fxLabel(self.view.W / 2, self.board.floorY - 140, '补给 +' + reviveN + ' 颗继续本局!', { size: 28, color: '#ffd166', life: 1.5 });
    }

    if (this.platform.hasRewardedAd && this.platform.hasRewardedAd(unitId)) {
      MG.music.suspend();
      this.platform.showRewardedAd(unitId, function (ok) {
        MG.music.resumeIfNeeded();
        if (ok) grantRevive();
        else self.fxLabel(self.view.W / 2, self.board.floorY - 140, '需完整观看视频才可补珠哦', { size: 22, color: '#fff8ea', life: 1.2 });
      });
    } else if (this.platform.isMinigame) {
      this.platform.captureShareCard && this.platform.captureShareCard();
      this.platform.share('弹珠用完啦，快来帮我接力「弹弹弹珠吧」！');
      grantRevive();
    } else {
      grantRevive();
    }
  };

  Game.prototype.cycleMusic = function () {
    var name = MG.music.next();
    this.platform.storage.set('mm_song', MG.music.current());
    var isArc = this.theme === 'arcade';
    this.fxLabel(150, (this.iconRowY || 42) + 54, '♪ ' + name, {
      size: 22,
      color: isArc ? '#fff8ea' : '#2f2d29',
      stroke: isArc ? 'rgba(60,34,6,0.7)' : 'rgba(255,255,255,0.9)',
      life: 1.5
    });
    MG.audio.play('click');
  };

  Game.prototype.toggleMute = function () {
    this.muted = MG.audio.toggleMuted();
    this.platform.storage.set('mm_mute', this.muted);
    MG.music.setMuted(this.muted);
    if (!this.muted) MG.audio.play('click');
  };

  /* 保存当前权威进度。奖励在中奖时已经并入 Total,这里不能再加整局计数。
   * 调用时机:中奖、切后台、暂停、回主菜单、结算。
   * 玩具球只增不减;礼品卡是余额,消费后必须按当前值落盘。 */
  Game.prototype.persistProgress = function () {
    if (this.runIsDemo) return;          /* 演示局整局不入档 */
    var s = this.platform.storage;
    /* Total 在中奖时已经入账,是当前唯一权威余额。这里不再叠加整局计数,
     * 否则"保存后重开"会漏算,"结算后保存"又可能重复算。
     * 礼品卡可被消费,必须保存当前余额,而不是只增不减的历史高水位。 */
    /* 玩具球总数只增不减:两个标签页共用存档时,旧页面不能把新页面
     * 已写入的更大总数覆盖回去。若存储里已有更高值,采纳它作为权威值。
     * 礼品卡是可消费余额,所以必须按当前余额写入,不能取历史最大值。 */
    var storedPrizes = Math.max(0, s.get('mm_prizes', 0) | 0);
    if (storedPrizes > this.prizeBallsTotal) {
      this.prizeBallsTotal = storedPrizes;
    } else if (storedPrizes !== this.prizeBallsTotal) {
      s.set('mm_prizes', this.prizeBallsTotal);
    }
    if ((s.get('mm_cards', 0) | 0) !== this.giftCardsTotal) {
      s.set('mm_cards', this.giftCardsTotal);
    }

    /* 最高单次:每日挑战不参与。新纪录徽章以开局快照为准,见 endRound。 */
    if (this.mode !== 'daily' && this.maxWin > this.bestWin && this.maxWin > 0) {
      this.bestWin = this.maxWin;
      s.set('mm_bestwin', this.bestWin);
    }
    if (this.totalLaunches > (s.get('mm_total_launches', 0) | 0)) {
      s.set('mm_total_launches', this.totalLaunches);
    }
    if (this.totalWins > (s.get('mm_total_wins', 0) | 0)) {
      s.set('mm_total_wins', this.totalWins);
    }
    if (this.bestStreak > (s.get('mm_best_streak', 0) | 0)) {
      s.set('mm_best_streak', this.bestStreak);
    }
  };

  Game.prototype.endRound = function () {
    if (this.roundEnded) return;
    this.roundEnded = true;
    /* 演示模式:整局成绩不落盘、不上传,退出即丢弃 */
    if (this.runIsDemo) {
      this.lastEarned = this.maxWin;
      this.state = 'result';
      this.stateT = 0;
      MG.audio.play('over');
      return;
    }
    /* 每日挑战也照常给玩具球/礼品卡/图鉴(那是"赢了多少"的副产品),
     * 只是不参与"最大单次纪录"和好友排行 —— 每日棋盘每天固定,
     * 上传到生涯排行会和常规对局混在一起比较,失去意义。
     *
     * 存档统一走 persistProgress;奖励已在中奖时入账,这里只保存权威值。 */
    if (this.mode !== 'daily') {
      this.newRecord = this.maxWin > this.bestWinAtRunStart && this.maxWin > 0;
    }
    /* 每日挑战:记录当天最好成绩(按总赢取,不看单发)。
     * 0 分只是"今天还没赢",不能标成新纪录。 */
    if (this.mode === 'daily') {
      var dailyNewDay = this.dailyKey !== this.dailyBestKey;
      var prevDailyBest = this.dailyBest;
      if (dailyNewDay || this.runEarned > prevDailyBest) {
        this.dailyBest = this.runEarned;
        this.dailyBestKey = this.dailyKey;
        this.dailyNewRecord = this.runEarned > 0 && (dailyNewDay || this.runEarned > prevDailyBest);
        this.platform.storage.set('mm_daily_best', this.dailyBest);
        this.platform.storage.set('mm_daily_best_key', this.dailyBestKey);
      }
    }
    this.lastEarned = this.maxWin;
    /* 奖励已在中奖时入账;整局计数保留给结算页和续命后的第二次结算。
     * 这里只持久化权威余额,不折叠、不清零,因此不会漏算或重复累计。 */
    this.persistProgress();
    this.state = 'result';
    this.stateT = 0;
    /* 排行榜上报:每日挑战也要传 —— 好友榜有一个「今日」榜单,
     * 之前 daily 模式整块被跳过,导致那个榜单永远是空的。
     * uploadScore 内部只上传"变大了"的项,所以这里传全量不会浪费请求。 */
    if (this.platform.uploadScore) {
      var dbForUpload = (this.dailyBestKey === U.todayKey()) ? this.dailyBest : 0;
      this.platform.uploadScore(this.bestWin, this.prizeBallsTotal, dbForUpload,
        dbForUpload > 0 ? this.dailyBestKey : '');
    }
    this.platform.captureShareCard && this.platform.captureShareCard();
    MG.audio.play(this.newRecord ? 'record' : 'over');
  };

  /* ================= 倍率档位与亮灯 ================= */

  Game.prototype.tier = function () {
    return CFG.tiers[U.clamp(this.selIdx, 0, CFG.tiers.length - 1)];
  };

  /* 余额不足当前档位时自动退到最高可投档位 */
  Game.prototype.clampTier = function () {
    while (this.selIdx > 0 && CFG.tiers[this.selIdx].cost > this.bank) {
      this.selIdx--;
    }
  };

  /* 切档:仅在场上无飞行中的弹珠时允许。
   * 否则玩家可先用高档位(高 mult)发射、飞行途中切到低档位(亮灯多)来刷珠子 ——
   * 投入按 low cost 计、赔付按 high mult 算,每发稳赚。 */
  Game.prototype.selectTier = function (idx) {
    var t = CFG.tiers[idx];
    if (!t || t.cost > this.bank || idx === this.selIdx) return;
    if (this.world && this.world.balls.length > 0) {
      this.fxLabel(this.board.lane.cx - 10, this.board.lane.floorY - 160, '等上一颗落定再换倍率', { size: 21, color: '#fff8ea', life: 0.9 });
      return;
    }
    this.selIdx = idx;
    /* 切档只改变"亮几个"(取固定顺序的前 N 个),不重排位置:
     * 重排会让玩家反复横跳把亮灯刷到有利洞口(零成本无限刷新)。 */
    this.applyLit();
    this.tierPopT = 0.2;
    MG.audio.play('click');
  };

  /* 应用亮灯:每发只重排熄灭顺序一次,切档时只改变取前 N 个。
   * 早先每次切档都重新随机,玩家可反复横跳把亮灯刷到有利洞口(零成本无限刷新)。
   * 现在 litOrder 固定,切档只改变亮几个,位置不再随切档变化。
   * reshuffle=true 用于球落定/开局/续命等"新一发"时机。
   *
   * 演示模式特例:亮灯洞只在"三档表能命中的洞"里挑。演示模式必须 100% 必中,
   * 而表不可能覆盖全部 13 洞(见 _buildDemoTable 的说明),所以让亮灯迁就表,
   * 而不是让表去追亮灯。这样每个亮灯洞至少有一条已验证的弹道,必中由构造保证。
   * 玩家的实际体验完全不受影响 —— 亮灯依然是从洞里随机挑的,只是池子小一点。
   *
   * 用 _litPoolSig 而不是 litOrder.length !== holes.length 来判断"顺序是否陈旧":
   * 演示模式的池子本来就不是 13 个,拿长度比会每次切档都误判成陈旧并重排,
   * 正好破坏上面"切档不重排"的规则。 */
  /* 只让影响每日玩法的随机数走日期随机流;视觉、音效和图鉴抽取仍独立。 */
  Game.prototype.playRandom = function () {
    return this.mode === 'daily' && this._dailyRng ? this._dailyRng() : Math.random();
  };
  Game.prototype.playRand = function (a, b) {
    return a + this.playRandom() * (b - a);
  };

  Game.prototype.applyLit = function (reshuffle) {
    var holes = this.board.holes;
    var i;
    var litN = Math.min(this.tier().lit, holes.length);

    var pool = null;
    if (this.runIsDemo && this._demoTables) {
      pool = this._demoReachable();
      /* 池子比需要亮的还少就别用了(理论上不会:DEMO_COVER=6 > 最大亮灯 5),
       * 宁可退回全洞亮,也不要画出比档位少的灯 */
      if (pool.length < litN) pool = null;
    }
    var sig = pool ? 'd:' + pool.join(',') : 'all';

    if (reshuffle || !this.litOrder || this._litPoolSig !== sig) {
      var order = pool ? pool.slice() : [];
      if (!pool) for (i = 0; i < holes.length; i++) order.push(i);
      for (i = order.length - 1; i > 0; i--) {
        var k = Math.floor(this.playRandom() * (i + 1));
        var tmp = order[i]; order[i] = order[k]; order[k] = tmp;
      }
      this.litOrder = order;
      this._litPoolSig = sig;
    }

    /* 兜底:池子刚变小(比如切到亮灯更多的档)时,顺序可能不够长 */
    if (this.litOrder.length < litN) {
      var all = [];
      for (i = 0; i < holes.length; i++) all.push(i);
      for (i = all.length - 1; i > 0; i--) {
        var k2 = Math.floor(this.playRandom() * (i + 1));
        var t2 = all[i]; all[i] = all[k2]; all[k2] = t2;
      }
      this.litOrder = all;
      this._litPoolSig = 'all';
    }

    for (i = 0; i < holes.length; i++) holes[i].lit = false;
    for (i = 0; i < litN; i++) holes[this.litOrder[i]].lit = true;
  };

  /* ================= 输入:按住蓄力 / 松手发射 ================= */

  Game.prototype.cancelInput = function () {
    this._press = null;
    this._chargeKey = null;
    this._dragPower = null;
    this.charging = false;
    this.sliderArmed = false;
    this._rankDragY = null;
  };

  Game.prototype.handleDown = function (pt) {
    MG.audio.unlock();
    MG.music.unlock();
    var p = this.toLogical(pt.x, pt.y);
    for (var i = this.frameButtons.length - 1; i >= 0; i--) {
      var b = this.frameButtons[i];
      if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
        b.cb();
        return;
      }
    }
    if (this.state === 'rank' && this.platform.name === 'wechat' && this._rankBox) {
      var rb = this._rankBox;
      if (p.x >= rb.x && p.x <= rb.x + rb.w && p.y >= rb.y && p.y <= rb.y + rb.h) {
        this._rankDragY = p.y;
        return;
      }
    }
    if (this.state === 'pause' && this.sliders) {
      for (var s = 0; s < this.sliders.length; s++) {
        var sl = this.sliders[s];
        if (p.x >= sl.x - 20 && p.x <= sl.x + sl.w + 20 && Math.abs(p.y - sl.knobY) < 32) {
          this.sliderArmed = sl;
          this.setChannelVolume(sl, p.x);
          return;
        }
      }
    }
    if (this.state !== 'play' || this.charging) return;
    if (this.world.balls.length > 0) {
      if (this.mode === 'normal' && !this.runIsDemo &&
          p.x >= 0 && p.x <= this.board.W && p.y >= this.board.backH && p.y <= this.board.floorY) {
        p.ball = this.world.balls[0];
        this._press = p;
        return;
      }
      this.fxLabel(this.board.lane.cx - 10, this.board.lane.floorY - 130, '等上一颗落定', { size: 22, color: '#fff8ea', life: 0.8 });
      return;
    }
    if (this.bank < this.tier().cost) {
      this.fxLabel(this.board.lane.cx - 10, this.board.lane.floorY - 80, '弹珠不够', { size: 22, color: '#e8352e' });
      return;
    }
    /* 右侧发射道是弹簧拉杆,按住不动不会蓄力。GO 保留长按操作,
     * 开始下拉后同样由位移控制。按下时确定行程,回推时按原路减力。 */
    var l = CFG.launcher, lane = this.board.lane;
    p.travel = U.clamp(this.view.H - p.y - l.edgeGap, l.dragStart * 2, l.dragRange);
    p.onRod = (p.x >= lane.x0 && p.x <= this.board.W && p.y >= lane.top && p.y <= lane.floorY) ||
      (Math.abs(p.x - lane.cx) <= 48 && p.y >= lane.spawn.y - CFG.ballR && p.y <= lane.plunger.guideY + 8);
    if (p.onRod) p.travel = lane.plunger.stroke;
    p.slack = Math.min(l.dragStart, p.travel * 0.2);
    this._dragPower = p.onRod ? 0 : null;
    this._press = p;
    this.charging = true;
    this.chargeT = 0;
  };

  Game.prototype.handleMove = function (pt) {
    var start = this._press;
    if (this.state !== 'play' || !start) return;
    var p = this.toLogical(pt.x, pt.y);
    var dx = p.x - start.x, dy = p.y - start.y;
    if (start.ball) {
      /* 只识别一次明确的横划,按下时的球已落定也不能操作下一颗。 */
      if (Math.abs(dx) >= CFG.nudge.swipe && Math.abs(dx) > 1.5 * Math.abs(dy)) {
        this._press = null;
        if (start.ball === this.world.balls[0]) this.nudge(dx < 0 ? -1 : 1);
      }
    } else if (this.charging) {
      if (this._dragPower != null || (Math.abs(dy) >= start.slack && Math.abs(dy) > Math.abs(dx))) {
        /* 上推回原位就卸力,继续向上也不能触发计时发射。 */
        this._dragPower = U.clamp(dy / start.travel, 0, 1);
        if (this._dragPower === 1 && !start.atStop) {
          start.atStop = true;
          this.platform.vibrate();
        }
      }
    }
  };

  Game.prototype.nudge = function (direction) {
    if (this.state !== 'play' || this.mode !== 'normal' || this.runIsDemo || Math.abs(direction) !== 1) return false;
    var m = this.world.balls[0], b = this.board, n = CFG.nudge;
    if (!m || m.dead || !m.nudgeReady || m.age - m.lastNudge < n.cooldown) return false;
    /* 第一排钉子比弹道口高,一撞上就允许拨,反弹向上时仍然有效。 */
    var divider = b.dividers[0];
    if (m.x >= b.lane.x0 - m.r || (!m.hitPin && m.y < CFG.layout.pegTop) ||
        m.y >= divider.y1 - m.r - divider.half) return false;
    m.vx += direction * n.impulse;
    m.nudges++;
    m.nudgeReady = false;
    m.lastNudge = m.age;
    MG.audio.play('click', { vol: 0.6, pitch: 0.7 });
    this.platform.vibrate();
    return true;
  };

  Game.prototype.setChannelVolume = function (sl, x) {
    var v = U.clamp((x - sl.x) / sl.w, 0, 1);
    v = Math.round(v * 100) / 100;
    if (sl.key === 'music') {
      this.volMusic = v;
      MG.music.setVolume(v);
      this.platform.storage.set('mm_vol_music', v);
    } else {
      this.volSfx = v;
      MG.audio.setVolume(v);
      this.platform.storage.set('mm_vol_sfx', v);
    }
  };

  Game.prototype.handleUp = function (pt) {
    this._rankDragY = null;
    if (this.sliderArmed) { this.sliderArmed = false; return; }
    if (pt && this._chargeKey) return;
    if (pt) this.handleMove(pt);
    var press = this._press;
    this._press = null;
    if (!this.charging) return;
    var l = CFG.launcher;
    var cancel = this._dragPower != null && press && this._dragPower * press.travel <= press.slack / 2;
    var quick = this._dragPower == null && this.chargeT < l.tapJudge;
    var pull = this.chargePower();
    this.cancelInput();
    /* GO 短按沿用轻弹力度,回弹仍从松手时的实际位置开始。 */
    if (!cancel && this.state === 'play') this.launch(quick ? l.tapPower : pull, pull || l.tapPower);
  };

  Game.prototype.handleKey = function (msg) {
    if (!msg) return;
    if (msg.action === 'mute') {
      this.toggleMute();
      return;
    }
    if (msg.action === 'pause') {
      if (this.state === 'play') this._onPause();
      else if (this.state === 'pause') this._onResume();
      else if (this.state === 'help' || this.state === 'collection' || this.state === 'rank') this.closeSubmenu();
      return;
    }
    if (this.state !== 'play') return;
    if (msg.action === 'tier') {
      this.selectTier(msg.index);
      return;
    }
    if (msg.action === 'nudge') {
      this.nudge(msg.direction);
      return;
    }
    if (msg.action === 'charge') {
      var key = msg.code || 'charge';
      if (msg.down) {
        if (this.charging || this._press || this.world.balls.length > 0 || this.bank < this.tier().cost) return;
        MG.audio.unlock();
        MG.music.unlock();
        this.charging = true;
        this.chargeT = 0;
        this._chargeKey = key;
      } else if (this._chargeKey === key) {
        this.handleUp();
      }
    }
  };

  Game.prototype.chargePower = function () {
    if (this._dragPower != null) return this._dragPower;
    var l = CFG.launcher;
    var rise = 0.5 / l.chargeSpeed, period = 2 * rise + l.fullHold;
    var t = this.chargeT % period;
    /* 保留原来上升速度,峰值稍停。舍去不同帧分割带来的浮点尾差。 */
    return Math.round(Math.min(1, t / rise, (period - t) / rise) * 1e6) / 1e6;
  };

  /* 待发时球停在托珠口。松手后仍用同一颗球,直到杆头接触才有初速度。 */
  Game.prototype.loadedBall = function () {
    if (!this._readyBall) {
      var spawn = this.board.lane.spawn;
      var skin = this.skinIdx % C.marbleTints.length;
      this._readyBall = new MG.entities.Marble(spawn.x, spawn.y, 0, 0, skin);
      this._readyBall.style = MG.collection ? MG.collection.getBallAppearance(skin, C.marbleTints) : null;
    }
    return this._readyBall;
  };

  Game.prototype.plungerOffset = function () {
    var stroke = this.board.lane.plunger.stroke;
    if (this.charging) return stroke * this.chargePower();
    if (this._strike) {
      /* 弹簧从静止释放,按简谐运动的首个四分之一周期加速。 */
      return this._strike.distance * Math.cos(this._strike.time / CFG.launcher.returnTime * Math.PI / 2);
    }
    /* 碰到止挡后的短暂回震,不再向球施加冲量。 */
    if (this.launcherPulse <= 0) return 0;
    var t = 1 - this.launcherPulse;
    return this._recoil * Math.exp(-6 * t) * Math.abs(Math.sin(4 * Math.PI * t));
  };

  Game.prototype.launch = function (power, releasedPull) {
    if (this.state !== 'play' || this.launcherCool > 0) return;
    if (this.world.balls.length > 0) {
      this.fxLabel(this.board.lane.cx - 10, this.board.lane.floorY - 130, '等上一颗落定', { size: 22, color: '#fff8ea', life: 0.8 });
      return;
    }
    /* 每日挑战:发数用尽即本局结束。这里挡一道,避免玩家在最后一颗落定前
     * 又按下第二发(球场上没有球时 update 里的结束判定还没轮到)。 */
    if (this.mode === 'daily' && this.dailyShots >= 0 && this.launched >= this.dailyShots) {
      this.endRound();
      return;
    }
    var tier = this.tier();
    if (this.bank < tier.cost) {
      this.fxLabel(this.board.lane.cx - 10, this.board.lane.floorY - 80, '弹珠不够', { size: 22, color: '#e8352e' });
      return;
    }
    this.bank -= tier.cost;
    this.launched++;
    /* 演示模式不累加生涯发射数,否则关闭演示后会把假数据写进存档 */
    if (!this.runIsDemo) {
      this.totalLaunches++;
      this.platform.storage.set('mm_total_launches', this.totalLaunches);
    }

    /* 演示模式:亮灯布局在发球时完全不动(和正常对局一致),
     * 改为从"当前亮灯洞"里挑一个,用预计算表反解出能落进它的发射参数。
     * 玩家松手看到的灯,和他松手前一帧看到的灯是同一批 —— 没有任何跳变。 */
    var lane = this.board.lane;
    this._demoTarget = null;
    var shot = this.runIsDemo && this._demoShot(power);
    if (shot) this._demoTarget = this.board.holes[shot.idx];
    var params = shot ? shot.params : this._launchParams(power, this.playRand(-4, 4), this.playRand(0.996, 1.004));

    var m = this.loadedBall();
    this._readyBall = null;
    this.skinIdx++;
    m.bet = tier.cost;
    m.mult = tier.mult;
    /* 常规对局才录轨迹:演示模式的轨迹没有分享价值,而且每发都录会白占内存 */
    if (!this.runIsDemo) m.path = [];
    this.world.addBall(m);
    this.launcherCool = CFG.launcher.cooldown;
    if (releasedPull != null) {
      this._strike = { ball: m, params: params, distance: lane.plunger.stroke * releasedPull, time: 0 };
    } else {
      /* 直接指定初速的模拟从碰撞瞬间开始。 */
      this.strikeBall(m, params);
    }
  };

  Game.prototype.strikeBall = function (m, params) {
    var lane = this.board.lane;
    m.x = params.x;
    m.vx = params.vx;
    m.vy = params.vy;
    this._recoil = 8 * params.power;
    this.launcherPulse = 1;
    MG.audio.play('launch', { pitch: 0.83 + params.power * 0.24, vol: 0.48 + params.power * 0.52 });
    MG.fx.burst(this.fx, lane.spawn.x, lane.spawn.y, '#ffd166', 10, 240);
  };

  /* ================= 精彩一球:轨迹回放 =================
   *
   * 只保留本局"单发收益最高"的那一球。理由:
   *   - 结算页只有一个按钮的位置,存多条也没法一条条看
   *   - 每球 600 点 × 8 字节 ≈ 5KB,一局十几球全存意义不大
   * 收益相同则保留后出现的(更近、更符合玩家刚记住的那一球)。 */
  Game.prototype._rememberShot = function (holeIdx, gain, marble) {
    if (!marble || !marble.path || marble.pathN < 8) return;
    if (this.bestShot && gain < this.bestShot.gain) return;
    /* 复制一份:mal.path 会被后续球复用/丢弃,不能直接持有引用。
     * 末尾补上落洞瞬间的位置 —— 采样是 1/30s 定时,最后一帧可能差最多 33ms,
     * 不补的话回放里球会停在洞口上方一段距离。 */
    var n = marble.pathN;
    var copy = new Array((n + 1) * 2);
    for (var i = 0; i < n * 2; i++) copy[i] = marble.path[i];
    copy[n * 2] = marble.x;
    copy[n * 2 + 1] = marble.y;
    this.bestShot = {
      hole: holeIdx,
      gain: gain,
      mult: marble.mult || 2,
      path: copy,
      n: n + 1,
      /* 棋盘快照的关键几何:回放时棋盘可能已经换过(重开一局),
       * 轨迹坐标是旧棋盘的,所以要连同洞位一起存下来画 */
      holeCx: this.board.holes[holeIdx] ? this.board.holes[holeIdx].cx : 0,
      floorY: this.board.floorY,
      pw: this.board.pw,
      holeN: this.board.holeN
    };
  };

  /* ================= 演示模式:把落点"反解"成发射参数 =================
   *
   * 设计要点(这些是被观感问题逼出来的,改之前请先读完):
   *
   * 第一版是"发球时随机挑一个亮灯洞,末段把球吸过去" → 磁铁感,废弃。
   * 第二版是"发球时先预演落点,再把亮灯洞整个换成落点洞" → 球不再被吸,
   *   但每松一次手底部亮灯就整批跳变。正常对局里 applyLit 只在捕获后才重排,
   *   发球瞬间从不改灯,所以这个跳变是"正常游戏绝不会出现"的事件,录屏会露馅。
   *
   * 现在这版反过来:亮灯布局在发球时完全不动(和正常对局一致),
   * 改为从当前亮灯洞里挑一个,反解出一组能自然落进它的发射参数。
   * 这样球是被"这一下恰好能落进亮灯洞"地打出去的 —— 观感和普通对局无法区分。
   *
   * 反解靠一张预计算表:开局/换布局时枚举合法发射参数,跑影子物理记录落点。
   * 实测 13 个洞全部可达,建表约 112 次预演。 */

  function createWorld() {
    return new MG.physics.World({
      gravity: CFG.gravity, maxSpeed: CFG.maxSpeed, airDrag: CFG.airDrag, hz: CFG.physicsHz
    });
  }

  /* 实发与预演共用同一条弹簧曲线。 */
  Game.prototype._launchParams = function (power, jx, kSpeed) {
    var L = CFG.launcher;
    var cp = L.crestPower;
    var crest = this.board.crestSpeed || L.crestSpeed;
    var frac = (crest - L.minSpeed) / (L.maxSpeed - L.minSpeed);
    var lp;
    if (power <= cp) {
      var t = power / cp;
      lp = t * t * frac;
    } else {
      lp = frac + (1 - frac) * ((power - cp) / (1 - cp));
    }
    var speed = U.lerp(L.minSpeed, L.maxSpeed, lp);
    return {
      power: power,
      x: this.board.lane.spawn.x + jx * 0.4,
      vx: jx * 3,
      vy: -speed * kSpeed
    };
  };

  /* 预演一次发射,返回落点洞下标(-1 = 不会进洞)。
   * 用独立 World,几何数组只读共享(预演期间不会重建棋盘),只有弹珠是新的。 */
  Game.prototype._predictHole = function (x, y, vx, vy) {
    var b = this.board;
    var w = createWorld();
    w.circles = this.world.circles;
    w.segs = this.world.segs;

    var probe = new MG.entities.Marble(x, y, vx, vy, 0);
    w.addBall(probe);

    /* 发射点在弹道内,必须先飞出场再判定"滚回弹道",否则第一步就误判 */
    var leftLane = false;
    /* 长屏多次撞柱可能超过 5 秒。只收录 7 秒内自然入洞的轨迹。 */
    for (var s = 0; s < 420; s++) {
      w.step(DEMO_DT);

      /* 进洞:与真实捕获条件完全一致 */
      if (probe.y > b.capY - 6 && probe.y < b.floorY + 30 && probe.x < b.lane.x0 - 10) {
        return U.clamp(Math.floor((probe.x - b.innerX0) / b.pw), 0, b.holeN - 1);
      }
      if (probe.y > b.floorY + 40) return -1;
      if (!leftLane && probe.x < b.lane.x0 - 20) leftLane = true;
      if (leftLane && probe.x > b.lane.x0 - 5 && probe.y > b.lane.spawn.y - 6) return -1;
    }
    return -1;
  };

  /* 建"洞 → 发射参数"表,按蓄力档分三张。
   *
   * 为什么按档分:演示模式下如果只用一张表,不同蓄力都会飞到同一个洞 ——
   * 玩家感觉"力度根本没用"。分档后低/中/高三张表,玩家按多大力就查哪张表,
   * 弹道真的不一样。
   *
   * 关键约束(踩过坑):**不要试图覆盖全部 13 个洞**。
   * 实测三张表各扫满 17 个横向抖动 × 3 个速度系数,并集仍有棋盘只到 12 洞;
   * 那个缺的洞深扫 8718 次才找到一条弹道,等于 11 秒。所以"表覆盖全洞 =
   * 必中"这个前提本身不成立,覆盖率再高也只是把失败概率压小,压不到 0。
   *
   * 现在的做法是反过来:每档只建 DEMO_COVER 个洞(约 39ms,最差 36 次预演),
   * 再让 applyLit 只在"三档表的并集"里挑亮灯洞 —— 每个亮灯洞按定义都至少
   * 被一张表能命中,所以必中是由构造保证的,与覆盖率无关。
   *
   * 成本对比:覆盖 13 洞 337ms、覆盖 6 洞 39ms。省下的 300ms 换来
   * "开局第一发绝不失手",这才是演示模式的底线。 */
  var DEMO_POWERS = [0.42, 0.7, 0.95];   /* 低 / 中 / 高 */
  var DEMO_POWER_LO = [0, 0.56, 0.83];   /* 各档适用的蓄力下界 */
  var DEMO_POWER_HI = [0.56, 0.83, 1.01];
  /* 每档建几个洞。必须 >= 最大亮灯数(tiers 里最大 lit 是 5),
   * 否则 ×2 档亮 5 个洞时池子不够用。6 留一个余量。 */
  var DEMO_COVER = 6;

  /* 同步建全部三档。39ms 量级,落在开局/重开/resize 的转场里。
   * 早先是增量构建(每帧 3.5ms 预算),但它让"开局第一发"可能撞上还没
   * 建完的表 —— 演示模式的必中保证就此破功。确定性比省这 39ms 重要。 */
  Game.prototype._buildDemoTable = function () {
    var b = this.board;
    if (!b) return;
    var y = b.lane.spawn.y;
    var ks = [0.985, 1.0, 1.015];
    var tiers = [];
    var i, jx, si, ki, pr, idx;

    for (i = 0; i < DEMO_POWERS.length; i++) {
      var table = new Array(b.holeN);
      var found = 0;
      for (jx = 0; jx <= 16 && found < DEMO_COVER; jx++) {
        for (si = 0; si < (jx === 0 ? 1 : 2) && found < DEMO_COVER; si++) {
          for (ki = 0; ki < ks.length && found < DEMO_COVER; ki++) {
            pr = this._launchParams(DEMO_POWERS[i], jx * (si === 0 ? 1 : -1), ks[ki]);
            idx = this._predictHole(pr.x, y, pr.vx, pr.vy);
            if (idx >= 0 && !table[idx]) { table[idx] = pr; found++; }
          }
        }
      }
      tiers.push({ table: table, found: found, p: DEMO_POWERS[i] });
    }

    /* 再压一张并集表(洞下标 → 参数),取第一个能命中该洞的档。
     * 这不是给 _demoShot 用的(它要按蓄力选档),而是给"给定洞、要一组参数"
     * 的场景用,比如轨迹回放的复现、以及测试里注入固定参数。
     * 用并集而不是某单档,是因为单档都覆盖不到 13 洞。 */
    var flat = new Array(b.holeN);
    for (i = 0; i < tiers.length; i++) {
      for (var h = 0; h < b.holeN; h++) {
        if (!flat[h] && tiers[i].table[h]) flat[h] = tiers[i].table[h];
      }
    }

    this._demoTables = tiers;
    this._demoTable = flat;
  };

  /* 三档表的并集:演示模式下亮灯只从这里挑,保证每个亮灯洞都可达。
   * 走一遍 13 洞 × 3 档,与建表相比可忽略不计。 */
  Game.prototype._demoReachable = function () {
    var b = this.board;
    var tiers = this._demoTables;
    var out = [];
    if (!b || !tiers) return out;
    for (var i = 0; i < b.holes.length; i++) {
      for (var t = 0; t < tiers.length; t++) {
        if (tiers[t] && tiers[t].table && tiers[t].table[i]) { out.push(i); break; }
      }
    }
    return out;
  };

  /* 演示模式:按玩家真实蓄力发射,并保证落进亮灯洞。
   *
   * 早先版本从表里随机取一组参数,蓄力被完全忽略 —— 观感像放录像,
   * 每次多大力都飞同一处。现在按蓄力选档(低/中/高),各档是独立建的表,
   * 所以蓄力真的会改变弹道。
   *
   * 必中为什么成立:applyLit 已经保证亮灯洞全部落在"三档表的并集"里
   * (见 applyLit 的说明),所以池子永远非空。这里的选档只决定"用哪一档
   * 的参数打这个洞",不影响能不能进 —— 那是构造保证的。
   *
   * 兜底链(仅用于极端情况,正常路径走第 1 步):
   *   1. 玩家蓄力对应的那一档 → 用它(力度完全保真)
   *   2. 该档没覆盖亮灯洞 → 换相邻档
   *   3. 全都没有 → 任意档任意亮灯洞(表刚重建/刚开关演示的瞬间) */
  Game.prototype._demoShot = function (power) {
    var b = this.board;
    if (!this._demoTables) this._buildDemoTable();
    var tiers = this._demoTables;
    if (!tiers || !tiers.length) return null;

    var p = (power == null ? 0.55 : power);
    p = p < 0 ? 0 : (p > 1 ? 1 : p);

    /* 选档:找到 p 落在哪个区间 */
    var want = 0;
    for (var ti = 0; ti < DEMO_POWERS.length; ti++) {
      if (p >= DEMO_POWER_LO[ti] && p < DEMO_POWER_HI[ti]) { want = ti; break; }
    }

    /* 按"离目标档的距离"依次尝试,先近后远 */
    var order = [];
    for (var d = 0; d < DEMO_POWERS.length; d++) {
      if (want - d >= 0) order.push(want - d);
      if (d > 0 && want + d < DEMO_POWERS.length) order.push(want + d);
    }

    var i;
    for (var oi = 0; oi < order.length; oi++) {
      var tier = tiers[order[oi]];
      if (!tier || !tier.table) continue;
      var pool = [];
      for (i = 0; i < b.holes.length; i++) {
        if (b.holes[i].lit && tier.table[i]) pool.push(i);
      }
      if (pool.length) {
        var pick = pool[Math.floor(this.playRandom() * pool.length)];
        return { idx: pick, params: tier.table[pick], exact: (order[oi] === want) };
      }
    }

    /* 极端兜底:所有档都没覆盖亮灯洞时,取任意一张表里任意一个洞 */
    for (oi = 0; oi < tiers.length; oi++) {
      var t2 = tiers[oi];
      if (!t2 || !t2.table) continue;
      for (i = 0; i < b.holes.length; i++) {
        if (b.holes[i].lit && t2.table[i]) {
          return { idx: i, params: t2.table[i], exact: false };
        }
      }
    }
    return null;
  };

  /* ================= 物理事件 ================= */

  Game.prototype.onWorldEvent = function (e) {
    switch (e.type) {
      case 'peg': {
        e.ball.hitPin = true;
        e.circle.flash = 1;
        MG.fx.burst(this.fx, e.x, e.y, e.circle.led === 'red' ? '#ff8a7a' : (e.circle.led === 'green' ? '#8affb0' : '#ffffff'), 4, 130);
        if (e.speed > 70 && e.ball.pegSndT <= 0) {
          e.ball.pegSndT = 0.035;
          var strength = Math.min(1, e.speed / 900);
          MG.audio.play('peg', { pitch: 0.9 + 0.25 * strength, vol: 0.24 + 0.76 * strength });
        }
        break;
      }
      case 'bumper': {
        e.circle.pulse = 1;
        var rearmed = e.fired && e.ball.nudges === 1 && !e.ball.nudgeReady;
        if (rearmed) {
          e.ball.nudgeReady = true;
          if (e.ball.age - e.ball.lastNudge >= CFG.nudge.cooldown) this.platform.vibrate();
        }
        MG.fx.ring(this.fx, e.x, e.y, '#ffffff', 54, 0.3, 3);
        if (!(e.circle.sndCd > 0)) {
          e.circle.sndCd = 0.15;
          MG.audio.play('bumper', { vol: Math.min(1, 0.4 + e.speed / 1400), pitch: rearmed ? 1.25 : 1 });
        }
        break;
      }
      case 'wall': {
        if (e.ball.wallSndT <= 0 && e.speed > 420) {
          e.ball.wallSndT = 0.2;
          MG.audio.play('peg', { pitch: 0.55, vol: 0.3 });
        }
        break;
      }
    }
  };

  Game.prototype.fxLabel = function (x, y, str, opts) {
    opts = opts || {};
    var size = opts.size || 24;
    var half = str.length * size * 0.46 + 14;
    var cx = U.clamp(x, half, this.view.W - half);
    MG.fx.text(this.fx, cx, y, str, opts);
  };

  Game.prototype.refund = function (m) {
    this.bank += (m.bet || 1);
    /* 弱发滚回托珠口,原珠留在杆头。只重置飞行状态,保留颜色与旋转角。 */
    this.skinIdx--;
    this.loadedBall().spin = m.spin;
    m.dead = true;
    var lane = this.board.lane;
    this.fxLabel(lane.cx - 20, lane.floorY - 90, '力气太小 退' + (m.bet || 1) + '颗', { size: 24, color: '#fff8ea', life: 1.1 });
    MG.audio.play('click');
  };

  Game.prototype.rescueRefund = function (m) {
    this.bank += (m.bet || 1);
    MG.fx.drop(this.fx, m.x, m.y, m.r, C.marbleTints[m.skin % C.marbleTints.length]);
    m.dead = true;
    MG.fx.text(this.fx, m.x, m.y - 44, '退' + (m.bet || 1) + '颗', { size: 22, color: '#9a9a9a', life: 1.1 });
    MG.audio.play('click');
  };

  Game.prototype.setTheme = function (t) {
    this.theme = CFG.palettes[t] ? t : 'min';
    this.platform.storage.set('mm_theme', this.theme);
    MG.config.setTheme(this.theme);
    this._segSprites = {};
    this.buildBg();
  };

  Game.prototype.themeLabel = function () {
    var metas = CFG.themeMeta || [];
    for (var i = 0; i < metas.length; i++) {
      if (metas[i].id === this.theme) return metas[i].name;
    }
    return this.theme === 'arcade' ? '复古街机' : '极简';
  };

  Game.prototype.captureHole = function (m) {
    var b = this.board;
    /* 这里不做任何演示模式的位置修正:亮灯洞在发球时就已经被设成
     * 这颗球物理上的落点,所以 m.x 原样参与判定即可。 */
    var idx = U.clamp(Math.floor((m.x - b.innerX0) / b.pw), 0, b.holeN - 1);
    var hole = b.holes[idx];
    m.dead = true;

    if (hole.lit) {
      var gained = (m.bet || 1) * (m.mult || this.tier().mult);
      this.bank += gained;
      this.wins++;
      this.streak++;
      /* 连中奖励:连中达到阈值后,每次中奖额外给固定颗数。
       * 固定颗数是刻意的 —— 按比例放大会在 ×5 档做出正期望,能无限刷珠子
       * (详见 config.js 里 tiers 下方 streak 的注释与 tools/sim-streak7.js)。 */
      var sCfg = CFG.streak || {};
      var sMin = sCfg.minStreak || 3;
      var sBonus = 0;
      if (this.streak >= sMin && !this.runIsDemo) {
        sBonus = sCfg.bonusBalls || 0;
        this.bank += sBonus;
      }
      /* 演示模式不刷新生涯连胜,否则关闭演示后正常中一球就会把假连胜落盘 */
      if (!this.runIsDemo) {
        if (this.streak > this.bestStreak) this.bestStreak = this.streak;
        this.totalWins++;
        this.platform.storage.set('mm_total_wins', this.totalWins);
        this.platform.storage.set('mm_best_streak', this.bestStreak);
      }
      if (gained > this.maxWin) this.maxWin = gained;
      this.prizeBalls += 1;
      var gotCard = (m.mult || 2) >= CFG.giftCardMult;
      if (gotCard) this.giftCards += 1;
      /* 中奖即入账且只入账一次。prizeBalls/giftCards 是整局展示计数,
       * Total 是存档和排行榜的权威值;两条生命周期从此不再互相补偿。 */
      if (!this.runIsDemo) {
        this.prizeBallsTotal += 1;
        if (gotCard) this.giftCardsTotal += 1;
        this.persistProgress();
      }
      hole.flash = 1;
      MG.fx.drop(this.fx, m.x, m.y, m.r, (m.style && m.style.color) || C.marbleTints[m.skin % C.marbleTints.length]);

      /* 演示模式不抽图鉴:避免用必中刷满收藏进度 */
      var colDraw = (!this.runIsDemo && MG.collection) ? MG.collection.drawPrize() : null;
      if (colDraw && colDraw.isNew) {
        if (this.roundNewItems.indexOf(colDraw.item.name) < 0) this.roundNewItems.push(colDraw.item.name);
        this.fxLabel(this.view.W / 2, b.floorY - 235, '★ 解锁新图鉴: ' + colDraw.item.name, { size: 26, color: '#ffd166', life: 1.8 });        MG.audio.play('star');
      }
      if (this.streak >= 2) {
        this.fxLabel(this.view.W / 2, b.floorY - 348, '🔥 ' + this.streak + ' 连中!', { size: 32, color: '#ffcf5e', life: 1.4 });
      }

      /* 飘字行序(自上而下),纵向占位互不相交。
       * fx 文本每帧上浮 -70px/s,所以下面几行在 1.6s 生命周期里
       * 会一路升到「连中提示」那一带 —— 因此只有最后一行必须离洞带够远,
       * 前几行反而要往上排,才能让整个过程都不压洞口亮灯。
       *   (相对 floorY)                字号  占位
       *   连中提示   -348               32   -364..-332
       *   连中奖励   -268               22   -279..-257
       *   中奖 ×N    -196               56   -224..-168
       *   主收益     -118               26   -131..-105
       * 洞带上沿是 floorY-46,主收益升到生命周期末也只到 -230 附近,不压洞。 */
      if (sBonus > 0) {
        this.fxLabel(hole.cx, b.floorY - 268, '连中 +' + sBonus + ' 颗!', { size: 22, color: '#ffcf5e', life: 1.6 });
      }
      MG.fx.text(this.fx, this.view.W / 2, b.floorY - 196, '中 奖  ×' + (m.mult || 2), { size: 56, color: '#e8352e', life: 1.6 });
      this.fxLabel(hole.cx, b.floorY - 118, '+' + gained + ' 颗  玩具球+1' + (gotCard ? '  礼品卡+1' : ''), { size: 26, color: '#fff8ea', life: 1.5 });
      /* 本局累计收益:每日挑战按这个数比名次 */
      if (!this.runIsDemo) this.runEarned += gained + sBonus;
      /* 精彩一球:记下发球到落洞的完整轨迹,结算页可以回看。
       * 只留"本局单发收益最高"的那一球,避免每局都存十几条轨迹。 */
      this._rememberShot(idx, gained + sBonus, m);
      MG.fx.burst(this.fx, hole.cx, b.floorY - 30, '#ff4a3a', 44, 440);
      MG.fx.ring(this.fx, hole.cx, b.floorY - 30, '#ff4a3a', 120, 0.5, 6);
      MG.audio.play('jackpot');
      MG.fx.shake(this.fx, 10);
      this.platform.vibrate();
      this.platform.captureShareCard && this.platform.captureShareCard();
    } else {
      this.streak = 0;
      hole.flash = 0.6;
      MG.fx.drop(this.fx, m.x, m.y, m.r, (m.style && m.style.color) || C.marbleTints[m.skin % C.marbleTints.length]);
      MG.fx.burst(this.fx, m.x, b.floorY - 26, '#d9b26a', 8, 180);
      MG.audio.play('slot', { pitch: 0.85, vol: 0.6 });
    }
    this.clampTier();
    this.applyLit(true);
  };

  /* ================= 更新 ================= */

  Game.prototype.update = function (dt) {
    this.time += dt;
    this.stateT += dt;
    this.tierPopT = Math.max(0, this.tierPopT - dt);
    MG.fx.update(this.fx, dt);

    /* 回放:只推进播放进度,不跑物理。播放到 1 之后停在终帧,
     * 把「跳过」变成「返回结算」,由玩家决定什么时候走。 */
    if (this.state === 'replay') {
      if (!this.replayDone) {
        /* 一球大约 2~4 秒实际飞行;回放按 1.6 倍速播,既不拖沓又能看清路线 */
        this.replayT = Math.min(1, (this.replayT || 0) + dt * 1.6);
        if (this.replayT >= 1) this.replayDone = true;
      }
      return;
    }

    if (this.state !== 'play') return;

    /* 演示和每日挑战的整套玩法都按固定步长推进,不只是 world.step。
     * 球龄、卡球解救、捕获和结束计时也因此与渲染帧分割无关。
     * 普通局输入和计时跟随真实 dt,物理时钟由 World 统一处理。 */
    var fixedPlay = this.runIsDemo || this.mode === 'daily';
    var playSteps = 1;
    if (fixedPlay) {
      playSteps = 0;
      this._fixedAcc = (this._fixedAcc || 0) + dt;
      while (this._fixedAcc >= DEMO_DT && playSteps < DEMO_MAX_STEPS) {
        this._fixedAcc -= DEMO_DT;
        playSteps++;
      }
      if (this._fixedAcc > DEMO_DT * DEMO_MAX_STEPS) this._fixedAcc = 0;
    }
    for (var ps = 0; ps < playSteps; ps++) {
      this.updatePlay(fixedPlay ? DEMO_DT : dt);
    }
  };

  Game.prototype.updatePlay = function (dt) {
    var b = this.board;
    var i;

    /* update() 已决定本步使用固定 DEMO_DT 还是普通模式的真实 dt。 */
    if (this.charging && this._dragPower == null && this.world.balls.length === 0 && this.launcherCool <= 0) {
      this.chargeT += dt;
    }
    this.launcherCool -= dt;
    this.launcherPulse = Math.max(0, this.launcherPulse - dt * 4);

    /* 回弹和飞行共用本帧时间,只用触珠后剩下的时间推进弹道。
     * 回弹中的球占用发射道,不能连发、换倍率或借机重新拨球。 */
    var frameTime = dt;
    if (this._strike) {
      var strike = this._strike;
      strike.time += dt;
      dt = Math.max(0, strike.time - CFG.launcher.returnTime);
      if (strike.time >= CFG.launcher.returnTime - 1e-9) {
        this._strike = null;
        this.strikeBall(strike.ball, strike.params);
      }
    }
    if (dt > 0) this.world.step(dt);

    var balls = this.world.balls;
    var alive = 0;
    for (i = 0; i < balls.length; i++) {
      var m = balls[i];
      if (m.dead) continue;
      alive++;
      if (dt === 0) continue;

      m.age += dt;
      m.wallSndT -= dt;
      m.pegSndT -= dt;

      /* 拖尾(复用槽位对象避免高频分配) */
      m.trailT -= dt;
      if (m.trailT <= 0) {
        m.trailT = 0.035;
        if (m.trail.length < 7) {
          m.trail.push({ x: m.x, y: m.y });
        } else {
          var oldest = m.trail.shift();
          oldest.x = m.x; oldest.y = m.y;
          m.trail.push(oldest);
        }
      }

      /* 轨迹录制(只有开启 path 的球才录)。
       * 采样间隔 1/30s:回放是"看个大概",不需要逐帧精度,
       * 600 点上限 ≈ 20 秒,足够覆盖最长的一球,也把内存钉在十几 KB。 */
      if (m.path) {
        m.pathAcc = (m.pathAcc || 0) + dt;
        if (m.pathAcc >= 0.033) {
          m.pathAcc = 0;
          if (m.pathN < 600) {
            m.path[m.pathN * 2] = m.x;
            m.path[m.pathN * 2 + 1] = m.y;
            m.pathN++;
          }
        }
      }

      /* 演示模式不做任何飞行中干预:弹珠全程走真实物理,
       * 必中靠的是"发球时就把落点算准,再把亮灯洞设成那颗洞"(见 launch)。
       * 曾经在这里做过末段横移引导,观感像磁铁吸附,已废弃。 */

      var speed = Math.sqrt(m.vx * m.vx + m.vy * m.vy);

      /* 弹道内滚回检测 */
      if (m.x > b.lane.x0 - 5 && m.y > b.lane.spawn.y - 6) {
        if (speed < CFG.launcher.refundSlow) m.refundT = (m.refundT || 0) + dt;
        else m.refundT = 0;
        if (m.refundT > CFG.launcher.refundTime) { this.refund(m); continue; }
      } else {
        m.refundT = 0;

        if (m.y > b.capY - 6 && m.y < b.floorY + 30 && m.x < b.lane.x0 - 10) {
          this.captureHole(m);
          continue;
        }

        if (speed < 40) m.stuckTotal = (m.stuckTotal || 0) + dt;
        else m.stuckTotal = Math.max(0, (m.stuckTotal || 0) - dt * 2);
        if (m.rescueCd > 0) m.rescueCd -= dt;
        if (m.stuckTotal > 2.2 && !(m.rescueCd > 0)) {
          m.rescueCd = 0.6;
          m.rescues = (m.rescues || 0) + 1;
          m.vx += this.playRand(-240, 240);
          m.vy += this.playRand(60, 150);
          MG.fx.text(this.fx, m.x, m.y - 26, '解救', { size: 18, color: '#9a9a9a', life: 0.7 });
        }
        if (m.rescues > 4 || m.age > 25) {
          this.rescueRefund(m);
          continue;
        }
      }
    }

    dt = frameTime;
    for (i = 0; i < b.pegs.length; i++) b.pegs[i].flash = Math.max(0, b.pegs[i].flash - dt * 3.5);
    for (i = 0; i < b.bumpers.length; i++) {
      b.bumpers[i].pulse = Math.max(0, b.bumpers[i].pulse - dt * 3);
      if (b.bumpers[i].sndCd > 0) b.bumpers[i].sndCd -= dt;
    }
    for (i = 0; i < b.holes.length; i++) b.holes[i].flash = Math.max(0, b.holes[i].flash - dt * 2);

    if (!this.roundEnded && alive === 0) {
      var outOfBalls = this.bank < 1;
      /* 每日挑战:发数用尽也算结束 —— 此时可能还有珠子,但那已经不影响了 */
      var outOfShots = this.mode === 'daily' && this.dailyShots >= 0 && this.launched >= this.dailyShots;
      if (outOfBalls || outOfShots) {
        if (this.endTimer < 0) {
          this.endTimer = outOfShots && !outOfBalls ? 0.7 : 1.0;
        }
        this.endTimer -= dt;
        if (this.endTimer <= 0) { this.endTimer = -1; this.endRound(); }
      }
    }
  };

  /* ================= 渲染(委托 MG.renderer 绘制机台与场内动态) ================= */

  Game.prototype.buildBg = function () {
    if (MG.renderer) MG.renderer.buildBg(this);
  };

  Game.prototype.render = function () {
    var ctx = this.ctx;
    var p = this.platform;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.bg) {
      ctx.drawImage(this.bg, 0, 0);
    } else {
      ctx.fillStyle = C.cabYellow;
      ctx.fillRect(0, 0, p.canvas.width, p.canvas.height);
    }

    var s = this.view.scale * p.dpr;
    ctx.setTransform(s, 0, 0, s,
      (this.view.offX + this.fx.sx * this.view.scale) * p.dpr,
      (this.view.offY + this.fx.sy * this.view.scale) * p.dpr);

    this.frameButtons.length = 0;

    var st = this.state;
    var isSub = (st === 'help' || st === 'collection' || st === 'rank');
    var allowTopHud = !isSub && st !== 'replay';

    /* 顶部图标簇(全屏遮罩时不注册底层按钮,防穿透) */
    MG.ui.iconButton(this, 56, this.iconRowY, 24, 'sound', allowTopHud ? this._onToggleMute : null);
    MG.ui.iconButton(this, 106, this.iconRowY, 24, 'music', allowTopHud ? this._onCycleMusic : null);
    if (p.name === 'douyin' && st === 'menu') {
      MG.ui.iconButton(this, 206, this.iconRowY, 24, 'sidebar', this._onSidebar);
    }
    if (st !== 'menu') {
      MG.ui.iconButton(this, 156, this.iconRowY, 24, 'home', allowTopHud ? this._onBackHome : null);
    }

    if (st === 'menu') {
      MG.ui.renderMenu(this, false);
    } else if (st === 'help') {
      MG.ui.renderMenu(this, true);
      MG.ui.renderHelp(this);
    } else if (st === 'collection') {
      MG.ui.renderMenu(this, true);
      MG.ui.renderCollection(this);
    } else if (st === 'rank') {
      MG.ui.renderMenu(this, true);
      MG.ui.renderRank(this);
    } else {
      this.renderPlay();
      if (st === 'pause') MG.ui.renderPause(this);
      else if (st === 'result') MG.ui.renderResult(this);
      else if (st === 'replay') MG.ui.renderReplay(this);
    }

    /* 菜单/二级页提示飘字统一在最上层绘制 */
    if ((st === 'menu' || isSub) && MG.fx.hasActive(this.fx)) {
      MG.fx.render(ctx, this.fx);
    }
  };

  Game.prototype.renderPlay = function () {
    if (MG.renderer) MG.renderer.renderPlay(this);
  };

  Game.prototype.drawSeg = function (slotKey, rect, text) {
    if (MG.renderer) MG.renderer.drawSeg(this, slotKey, rect, text);
  };

  /* ================= 主循环 ================= */

  Game.prototype.frame = function (dt) {
    this.update(dt);
    this.render();
  };

  Game.prototype.start = function () {
    var self = this;
    this._last = 0;
    var g = typeof GameGlobal !== 'undefined' ? GameGlobal : (typeof window !== 'undefined' ? window : null);
    var cvs = this.platform.canvas;
    var raf = null;
    if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame;
    else if (cvs && typeof cvs.requestAnimationFrame === 'function') raf = function (cb) { cvs.requestAnimationFrame(cb); };
    else if (g && typeof g.requestAnimationFrame === 'function') raf = function (cb) { g.requestAnimationFrame(cb); };
    var nowSec = (typeof performance !== 'undefined' && typeof performance.now === 'function')
      ? function () { return performance.now() / 1000; }
      : function () { return Date.now() / 1000; };
    function loop() {
      if (raf) raf(loop);
      var t = nowSec();
      if (!self._last) self._last = t;
      var dt = Math.max(0, Math.min(0.05, t - self._last));
      self._last = t;
      try {
        self.frame(dt);
      } catch (e) {
        var msg = String((e && e.stack) || e);
        if (!self.errors) self.errors = [];
        if (self.errors.indexOf(msg) < 0 && self.errors.length < 20) self.errors.push(msg);
        try { console.error('[MG frame]', e); } catch (e2) { }
      }
    }
    if (raf) raf(loop);
    else setInterval(loop, 16);
  };

  MG.Game = Game;
})(typeof GameGlobal !== 'undefined' ? GameGlobal : (typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this)));
