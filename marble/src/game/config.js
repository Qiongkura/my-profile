/* 弹弹珠机 - 全局配置与调参 (命名空间: MG.config)
 * 复刻「玻璃珠自动贩卖游艺机」:
 *   - 右下角拉杆把弹珠往上弹,沿右侧弹道冲过顶部导弧拐入斜面场地
 *   - 场地斜面约 45°(低重力慢滚),弹珠穿过 LED 钉阵滚落
 *   - 右下角自选投入弹珠数(1~5 颗)= 选倍率 ×2~×6;
 *     投入越多亮灯的洞越少;从亮灯洞滑落赢回 投入×倍率 颗弹珠
 *   - 洞口没有分数,只负责亮灯
 */
(function (root) {
  'use strict';
  var MG = root.MG || (root.MG = {});

  var CFG = {
    /* 版本号:必须肉眼可见,否则"我跑的是不是新版"永远靠猜。
     *
     * 这里写死 dev 给浏览器调试用;构建时 tools/build-minigames.js 会把
     * 这两行重写成实际版本 + 构建时间,所以真机上显示的永远是上传时那个包,
     * 不用再靠对比截图去猜。格式:1.2.10 · 1130-1548 */
    VERSION: 'dev',
    BUILD_AT: '',

    /* 逻辑分辨率:宽度固定 750,高度按屏幕比例自适应 */
    DESIGN_W: 750,
    H_MIN: 1200,
    H_MAX: 1560,

    /* 物理:斜面滚珠(低重力慢滚),弹道爬升需要较高初速 */
    gravity: 2000,       // 斜面下滑分量(真实 45° 倾斜比例)
    physicsHz: 720,      // 60 帧每帧 12 步,最高速时每步移动不到 5 个单位
    maxSpeed: 3400,        // 全局限速
    airDrag: 0.1,
    ballR: 15,
    pegR: 9,

    /* 布局 */
    layout: {
      backH: 323,          // 顶部标题面板高度(底缘 = 顶轨上缘 323,与轨相接,不浮空)
      panelH: 250,         // 底部操作台
      fieldX0: 21,         // 场地左缘(左墙轨中心,轨带 14..28 与白框相接,沿边界)
      ceilingY: 330,       // 顶部导轨(轨带上缘与标题面板底缘齐平)
      cornerR: 64,         // 左右导流圆弧角(缩小:两侧导轨大部分竖直,只留小圆角)
      laneW: 80,           // 右侧弹道宽(内墙 face 到右墙 face 40px,球径 30 顺滑通过)
      laneTop: 445,        // 弹道内墙顶端,弹珠越过它进入场内
      pegTop: 430,
      pegBottomPad: 160,
      bumpers: { r: 17, boost: 310, fx: [0.22, 0.7, 0.45], fy: [0.3, 0.42, 0.68] }
    },

    /* 底部洞口:13 个,没有分数,只会亮灯 */
    pockets: {
      count: 13,
      capOff: 46
    },

    /* 倍率档位:右下角自选投入弹珠数 → 倍率 / 亮灯数 */
    tiers: [
      { cost: 1, mult: 2, lit: 5 },
      { cost: 2, mult: 3, lit: 4 },
      { cost: 3, mult: 4, lit: 3 },
      { cost: 4, mult: 5, lit: 2 },
      { cost: 5, mult: 6, lit: 1 }
    ],
    winBase: 0,            // 中奖直接赢 投入×倍率 颗弹珠(无额外基础分)
    giftCardMult: 6,       // ×6 及以上中奖送礼品卡
    startBank: 20,         // 每局初始弹珠库

    /* 连中奖励:连中达到 minStreak 后,每次中奖额外追加减固定颗数。
     *
     * 为什么是"固定颗数"而不是"多亮一个洞 / 赔付×1.5":
     *   基础 RTP 各档差异很大(×2 约 76.8%,×3/×4 约 92.3%,×6 仅 46.1%)。
     *   任何按比例放大的加成,都会把收益抬到"最强的那一档"上。
     *   实测「亮灯 +1」会让 ×5 档(投入4 倍率5 亮2)在连中≥2 时命中率变成
     *   3/13 = 23.1%,单发期望 = 0.231 × 20 / 4 ≈ 115%,直接变成可以无限刷珠子的口子;
     *   「连中后切 ×6」的混合打法长期 RTP 82.8%,也高于一直用 ×2 的 79.4%。
     *   固定颗数不随档位和投入放大,所以切档套利空间为 0(见 tools/sim-streak7/8.js)。
     *
     * 数值:连中≥3 每次 +2 颗 → 主线 ×2 档 RTP 76.8% → 88.2%(+11.4pp),
     * 且最优打法就是「一直用 ×2」,没有任何提高收益的换档策略。 */
    streak: {
      minStreak: 3,        // 从第几次连中开始给奖励(≥3)
      bonusBalls: 2        // 每次命中额外追加的弹珠数(固定,不随档位缩放)
    },

    /* 每日挑战:按日期播种棋盘,每天一张新棋盘;固定发数,比"这一局赢了多少"。
     *
     * 为什么用固定发数而不是"打到弹珠用完":
     *   现有经济的节奏是"珠子越少越难翻",同一张棋盘上每个人的局长度天差地别,
     *   比总收益就没有可比性。固定 20 发给所有人同样的出手次数,成绩才可比。
     *   发数用完或珠子不够投最便宜档位,本局即结束。 */
    daily: {
      shots: 20,           // 每天固定发数
      startBank: 20,       // 每日挑战的初始弹珠
      designH: 1334        // 全设备统一物理场地;屏幕只影响显示缩放
    },

    /* 发射(右下角,竖直向上) */
    launcher: {
      minSpeed: 500,       // 0% = 只弹起一点点,滚回退还
      maxSpeed: 3400,      // 100% = 掠过顶轨直到最左
      crestPower: 0.4,     // 蓄力 40% = 恰好飞出发射区(前段曲线终点)
      crestSpeed: 1900,    // 40% 时的临界速度(实测标定);后 60% 线性增大到 maxSpeed
      cooldown: 0.3,
      tapPower: 0.05,      // 快速点按 = 5% 轻弹(必须蓄力才有速度)
      chargeSpeed: 0.8,
      fullHold: 0.10,      // 拉满时短暂停留,不必抢在折返点松手
      dragStart: 16,       // 逻辑坐标。小幅手抖保留长按操作
      dragRange: 210,      // 台面其他位置的下拉行程
      stroke: 192,         // 375 宽屏下拉 96 像素到满力,握把与手指等距移动
      returnTime: 4 / 60,  // 弹簧从放手到首次触珠,与固定物理时钟对齐
      edgeGap: 22,         // 从底部 GO 起手时,在屏幕边缘前拉满
      tapJudge: 0.16,
      refundSlow: 60,      // 弹道内低速视为滚回
      refundTime: 0.4
    },

    /* 普通局拨球:只给横向冲量,碰到弹柱可再拨一次。 */
    nudge: { swipe: 46, impulse: 205, cooldown: 0.18 },

    /* 计分 */
    scoring: {
      bumper: 0,           // 大弹柱不再给分,纯物理乐趣
      bonusScore: 0        // 已由弹珠库经济取代
    },

    /* 激励视频广告与主题解锁定价 */
    ads: {
      wxUnitId: '',        // 开通微信流量主后填入激励视频广告位 ID
      dyUnitId: '',        // 开通抖音流量主后填入激励视频广告位 ID
      reviveBalls: 12      // 结算续局赠送弹珠数
    },
    themeCost: 3,          // 每套高级主题需要消耗的礼品卡数
    themeMeta: [
      { id: 'min', name: '极简', cost: 0 },
      { id: 'arcade', name: '复古街机', cost: 0 },
      { id: 'neon', name: '霓虹夜市', cost: 3 },
      { id: 'mint', name: '薄荷汽水', cost: 3 }
    ],

    colors: {},
    themeName: 'min',

    /* 双主题配色:极简(默认)/ 复古街机(可选,setTheme 原地覆写 colors) */
    palettes: {
      min: {
        /* 机台(暖白极简) */
        cabYellow: '#f6f4ef', cabYellowHi: '#fbfaf7', cabYellowLo: '#e7e4da',
        frame: '#ffffff', panelText: '#3a3a3a',
        fieldTop: '#f3f1ea', fieldBot: '#eeebe2',
        star: 'rgba(255,255,255,0.8)', glassShine: 'rgba(255,255,255,0.30)',
        ledRed: '#e8553f', ledGreen: '#58b26a', ledDim: 'rgba(0,0,0,0.10)',
        segBg: '#1d1d1f', segFrame: 'rgba(255,255,255,0.06)', segRed: '#ff5340',
        pegBody: '#ffffff', pegRim: 'rgba(0,0,0,0.10)', pegFlash: '#ffffff',
        bumperRing: 'rgba(0,0,0,0.12)',
        rail: '#2f2d29', railHi: '#3a3833', holeDark: '#141311', holeLit: '#ff4a38',
        marbleTints: ['#7ec8ff', '#ff9ecb', '#b5e8a0', '#ffd966', '#c9a8ff', '#ff8a5c'],
        text: '#3a3a3a', cream: '#ffffff', dim: '#9a9a9a', gold: '#ffcf5e', red: '#e8553f',
        /* 主题差异件 */
        laneArrow: 'rgba(0,0,0,0.14)', laneSlot: 'rgba(0,0,0,0.045)',
        laneEdge: '#dcd8cc', capDot: '#dcd8cc',
        trackMain: '#e0dcd1', trackHi: 'rgba(255,255,255,0.85)',
        dividerLine: 'rgba(255,255,255,0.28)', capFill: '#ffffff', capStroke: 'rgba(0,0,0,0.12)',
        holeStroke: 'rgba(255,255,255,0.10)',
        ledLabel: 'rgba(255,255,255,0.4)', finePrint: 'rgba(58,58,58,0.55)',
        barTrack: 'rgba(0,0,0,0.07)',
        goBg: '#3a3a3a', goPress: '#2e2e2e', goRing: null,
        selBg: '#3a3a3a', selSub: 'rgba(255,255,255,0.7)',
        pillBg: '#ffffff', pillLine: 'rgba(0,0,0,0.08)', pillText: '#3a3a3a',
        pillDis: 'rgba(0,0,0,0.04)', pillDisText: 'rgba(0,0,0,0.28)',
        pow1: '#c9c5bc', pow2: '#3a3a3a', pow3: '#e8553f',
        pulseColor: '#ffffff', pulseRing: 'rgba(58,58,58,'
      },
      arcade: {
        /* 机台(金黄街机) */
        cabYellow: '#f9b234', cabYellowHi: '#ffcf5e', cabYellowLo: '#e0961f',
        frame: '#f8f4ea', panelText: '#6b4409',
        fieldTop: '#f8e3ad', fieldBot: '#eccf85',
        star: 'rgba(255,255,255,0.8)', glassShine: 'rgba(255,255,255,0.30)',
        ledRed: '#ff4a3a', ledGreen: '#3ce06a', ledDim: 'rgba(120,80,30,0.35)',
        segBg: '#1c0604', segFrame: '#3a1508', segRed: '#ff3222',
        pegBody: 'rgba(255,255,255,0.85)', pegRim: 'rgba(166,120,52,0.75)', pegFlash: '#ffffff',
        bumperRing: 'rgba(166,120,52,0.9)',
        rail: '#8a5a22', railHi: '#a5712e', holeDark: '#31200c', holeLit: '#ff3b2e',
        marbleTints: ['#7ec8ff', '#ff9ecb', '#b5e8a0', '#ffd966', '#c9a8ff', '#ff8a5c'],
        text: '#6b4409', cream: '#fff8ea', dim: '#a8813f', gold: '#ffcf5e', red: '#e8352e',
        /* 主题差异件 */
        laneArrow: 'rgba(255,209,102,0.5)', laneSlot: 'rgba(120,80,30,0.14)',
        laneEdge: '#e0961f', capDot: '#ffcf5e',
        trackMain: '#e0961f', trackHi: '#ffcf5e',
        dividerLine: 'rgba(90,55,15,0.55)', capFill: '#fdf9f2', capStroke: '#c9973f',
        holeStroke: 'rgba(255,255,255,0.28)',
        ledLabel: 'rgba(255,120,100,0.75)', finePrint: 'rgba(107,68,9,0.8)',
        barTrack: 'rgba(90,55,15,0.25)',
        goBg: '#e0392e', goPress: '#c62f2f', goRing: '#ffffff',
        selBg: '#e8352e', selSub: '#ffd9c9',
        pillBg: '#fff8ea', pillLine: '#e8b45a', pillText: '#6b4409',
        pillDis: 'rgba(120,90,50,0.35)', pillDisText: 'rgba(107,68,9,0.5)',
        pow1: '#7ec850', pow2: '#ffb84d', pow3: '#ff5c47',
        pulseColor: '#ffd166', pulseRing: 'rgba(255,255,255,'
      },
      neon: {
        /* 机台(霓虹夜市) */
        cabYellow: '#14172b', cabYellowHi: '#1c203b', cabYellowLo: '#0d0f1d',
        frame: '#00e5ff', panelText: '#eaf6ff',
        fieldTop: '#161b33', fieldBot: '#0f1326',
        star: 'rgba(0,229,255,0.75)', glassShine: 'rgba(0,229,255,0.22)',
        ledRed: '#ff3d8b', ledGreen: '#00e5ff', ledDim: 'rgba(255,255,255,0.10)',
        segBg: '#090b14', segFrame: 'rgba(0,229,255,0.35)', segRed: '#ff4791',
        pegBody: '#272d52', pegRim: 'rgba(0,229,255,0.45)', pegFlash: '#00e5ff',
        bumperRing: 'rgba(0,229,255,0.6)',
        rail: '#0c0e1c', railHi: '#1d223d', holeDark: '#060710', holeLit: '#ff3d8b',
        marbleTints: ['#00e5ff', '#ff5ea8', '#8aff80', '#ffd84d', '#b88cff', '#ff8c42'],
        text: '#eaf6ff', cream: '#1c213d', dim: '#8b96bd', gold: '#ffd84d', red: '#ff3d8b',
        /* 主题差异件 */
        laneArrow: 'rgba(0,229,255,0.42)', laneSlot: 'rgba(0,0,0,0.35)',
        laneEdge: '#28305a', capDot: '#00e5ff',
        trackMain: '#28305a', trackHi: 'rgba(0,229,255,0.65)',
        dividerLine: 'rgba(0,229,255,0.35)', capFill: '#1c213d', capStroke: '#00e5ff',
        holeStroke: 'rgba(0,229,255,0.30)',
        ledLabel: 'rgba(0,229,255,0.65)', finePrint: 'rgba(190,205,240,0.55)',
        barTrack: 'rgba(255,255,255,0.08)',
        goBg: '#ff3d8b', goPress: '#d4276e', goRing: '#00e5ff',
        selBg: '#ff3d8b', selSub: 'rgba(255,255,255,0.85)',
        pillBg: '#202647', pillLine: 'rgba(0,229,255,0.3)', pillText: '#eaf6ff',
        pillDis: 'rgba(255,255,255,0.06)', pillDisText: 'rgba(255,255,255,0.28)',
        pow1: '#566494', pow2: '#00e5ff', pow3: '#ff3d8b',
        pulseColor: '#00e5ff', pulseRing: 'rgba(0,229,255,'
      },
      mint: {
        /* 机台(薄荷汽水) */
        cabYellow: '#dff5ec', cabYellowHi: '#eefbf5', cabYellowLo: '#c5eadc',
        frame: '#ffffff', panelText: '#235243',
        fieldTop: '#e7f8f1', fieldBot: '#d3f0e5',
        star: 'rgba(255,255,255,0.85)', glassShine: 'rgba(255,255,255,0.38)',
        ledRed: '#ff6b6b', ledGreen: '#2ec492', ledDim: 'rgba(35,82,67,0.12)',
        segBg: '#163027', segFrame: 'rgba(255,255,255,0.12)', segRed: '#ff7070',
        pegBody: '#ffffff', pegRim: 'rgba(46,196,146,0.28)', pegFlash: '#ffffff',
        bumperRing: 'rgba(46,196,146,0.35)',
        rail: '#244b3e', railHi: '#326655', holeDark: '#102920', holeLit: '#ff6b6b',
        marbleTints: ['#5ec8f2', '#ff8da1', '#67db9d', '#ffd166', '#b89cff', '#ff9666'],
        text: '#235243', cream: '#ffffff', dim: '#639182', gold: '#ffd166', red: '#ff6b6b',
        /* 主题差异件 */
        laneArrow: 'rgba(35,82,67,0.20)', laneSlot: 'rgba(35,82,67,0.06)',
        laneEdge: '#a8dec9', capDot: '#82cfb2',
        trackMain: '#b5e3d1', trackHi: 'rgba(255,255,255,0.9)',
        dividerLine: 'rgba(255,255,255,0.4)', capFill: '#ffffff', capStroke: 'rgba(46,196,146,0.32)',
        holeStroke: 'rgba(255,255,255,0.2)',
        ledLabel: 'rgba(180,255,228,0.55)', finePrint: 'rgba(35,82,67,0.58)',
        barTrack: 'rgba(35,82,67,0.09)',
        goBg: '#ff6b6b', goPress: '#e35555', goRing: null,
        selBg: '#255c4a', selSub: 'rgba(255,255,255,0.78)',
        pillBg: '#ffffff', pillLine: 'rgba(46,196,146,0.24)', pillText: '#235243',
        pillDis: 'rgba(35,82,67,0.06)', pillDisText: 'rgba(35,82,67,0.3)',
        pow1: '#9ed2be', pow2: '#2ec492', pow3: '#ff6b6b',
        pulseColor: '#ffffff', pulseRing: 'rgba(46,196,146,'
      }
    },

    setTheme: function (name) {
      var ok = this.palettes[name] ? name : 'min';
      var p = this.palettes[ok];
      var c = this.colors;
      for (var k in p) c[k] = p[k];
      this.themeName = ok;
    }
  };

  CFG.setTheme('min');

  MG.config = CFG;
})(typeof GameGlobal !== 'undefined' ? GameGlobal : (typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this)));
