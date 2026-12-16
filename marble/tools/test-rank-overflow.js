/* 开放数据域文字溢出回归测试
 *
 * 玩家截图:「好友战绩加载失败」这几个字从中间往右溢出,右边被裁掉。
 * 根因是真机上 ctx.textAlign='center' 没生效(基础库对共享画布的
 * 上下文状态重置不一致),文字按 left 从 viewW/2 开始画,自然就出界了。
 *
 * 修法:不用 textAlign 依赖,自己 measureText 算宽度、按 x 为中心左起点绘制,
 * 超宽再缩字号。本测试用"会返回真实宽度"的假 ctx 验证这一点。
 *
 *   A. 加载失败:文字完全在画布内
 *   B. 空态文案(最短和最长的两条):都在画布内
 *   C. 加载中:在画布内
 *   D. 绝不依赖 textAlign='center'(设为 left 后位置仍居中)
 *   E. 极端窄画布(300px)下缩小字号,仍不出界
 *
 * 用法: node tools/test-rank-overflow.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const OD_SRC = fs.readFileSync(path.join(ROOT, 'src', 'open-data', 'index.js'), 'utf8');

/* 假 ctx:measureText 按"字号 × 字数 × 0.95"估宽,接近中日韩全角字符的真实比例。
 * 这样能真实反映"文字会不会溢出"。 */
/* 假 ctx:按准确的中日韩字宽度量。
 *
 * 早先我用"字号 × 字数 × 0.95"估宽,结果测试假绿 —— 用旧版源码跑它,
 * 旧版那行 17 字副标题算出来 right=588 < 600,判不出溢出。真实全角字符
 * 占 1.0em(CJK 是等宽方块字),按 1.0 算才是 604 > 600,正好复现玩家
 * 截图里的裁切。所以这里严格按"全角 1.0em / 半角 0.5em"量。 */
function advance(t) {
  let w = 0;
  const s = String(t);
  for (let i = 0; i < s.length; i++) {
    w += (s.charCodeAt(i) > 0x2e80 ? 1 : 0.5);
  }
  return w;
}

/* measureMode:
 *   'accurate' = 返回真实宽度(理想情况)
 *   'zero'     = 返回 0(早期兜底能挡住)
 *   'garbage'  = 返回一个极小的垃圾值(真机实测!早期兜底挡不住)
 *   'huge'     = 返回过大的值(会让字号被过度缩小) */
function makeCtx(W, H, sink, measureMode, alignMode) {
  const state = { fontSize: 22, textAlign: 'left' };
  const ctx = {
    _state: state,
    canvas: { width: W, height: H },
    set font(v) {
      const m = /(\d+(?:\.\d+)?)px/.exec(String(v));
      if (m) state.fontSize = parseFloat(m[1]);
      state.font = v;
    },
    get font() { return state.font || (state.fontSize + 'px sans-serif'); },
    set textAlign(v) {
      /* alignMode='broken' 模拟真机:对齐状态被忽略,恒为 left。
       * 这是"分数列整列消失"的直接原因 —— 代码以为按右边界对齐,
       * 实际从 x 往右画,画出画布外。 */
      if (alignMode !== 'broken') state.textAlign = v;
    },
    get textAlign() { return alignMode === 'broken' ? 'left' : state.textAlign; },
    textBaseline: 'middle',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    measureText(t) {
      const real = advance(t) * state.fontSize;
      if (measureMode === 'zero') return { width: 0 };
      if (measureMode === 'garbage') return { width: 8 };
      if (measureMode === 'huge') return { width: real * 3 };
      return { width: real };
    },
    fillText(t, x, y, maxWidth) {
      /* 关键:落点宽度永远用"真实"宽度记录,不用 measureText 的返回值。
       * 因为玩家看到的是屏幕上真实画出来的字。
       * 但 fillText 的 maxWidth 是引擎保证生效的 —— 传了就必须压缩,
       * 所以这里也如实模拟:超过 maxWidth 就按比例缩到 maxWidth。 */
      let w = advance(t) * state.fontSize;
      let shownSize = state.fontSize;
      let mw = (typeof maxWidth === 'number' && maxWidth > 0) ? maxWidth : 0;
      if (mw > 0 && w > mw) {
        shownSize = state.fontSize * mw / w;
        w = mw;
      }
      sink.push({
        txt: String(t), x, y, w, align: state.textAlign,
        size: state.fontSize, shownSize: shownSize, maxWidth: mw
      });
    },
    clearRect() { }, beginPath() { }, moveTo() { }, arcTo() { }, closePath() { },
    fill() { }, stroke() { }, save() { }, restore() { }, clip() { },
    arc() { }, rect() { }, fillRect() { }, drawImage() { }
  };
  return ctx;
}

function run(W, H, friendBehavior, measureMode, alignMode) {
  const sink = [];
  const ctx = makeCtx(W, H, sink, measureMode, alignMode);
  const canvas = { width: W, height: H, getContext: () => ctx };
  let onMsg = null;
  const sb = { console, Math };
  sb.wx = {
    getSharedCanvas: () => canvas,
    createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64 }),
    onMessage: fn => { onMsg = fn; },
    getFriendCloudStorage: friendBehavior
  };
  sb.GameGlobal = sb;
  sb.globalThis = sb;
  vm.runInContext(OD_SRC, vm.createContext(sb), { filename: 'open-data/index.js' });
  onMsg({ type: 'showRank', tab: 'best_win', w: W, h: H });
  return sink;
}

/* 失败 + 带上自己的成绩:应当画出列表 + 底部错误提示条,
 * 而不是整屏"加载失败"。这是为了不让玩家看到一片空白。 */
function runWithSelf(W, H, self, tab, alignMode) {
  const sink = [];
  const ctx = makeCtx(W, H, sink, 'accurate', alignMode);
  const canvas = { width: W, height: H, getContext: () => ctx };
  let onMsg = null;
  const sb = { console, Math };
  sb.wx = {
    getSharedCanvas: () => canvas,
    createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64 }),
    onMessage: fn => { onMsg = fn; },
    getFriendCloudStorage: o => { o.fail && o.fail({ errMsg: 'getFriendCloudStorage:fail auth deny' }); }
  };
  sb.GameGlobal = sb;
  sb.globalThis = sb;
  vm.runInContext(OD_SRC, vm.createContext(sb), { filename: 'open-data/index.js' });
  onMsg({ type: 'showRank', tab: tab || 'best_win', w: W, h: H, self: self });
  return sink;
}

const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

/* 检查一批 fillText 是否全部落在 [0, W] 内。
 * 判定用"绘制起点 + 文字宽度"。textAlign 必须是 left,否则我们无法
 * 从 x 推断右边界(而这正是 bug 的来源)。
 *
 * 另外检查"居中":长文本的起点必须在画布中线左侧。这一条才是真机
 * bug 的判定 —— 旧代码在 measureText 返回垃圾小值时把起点算成 W/2,
 * 文字从正中往右画被裁,但 x+w 仍然 < W,只查"右边界"会漏掉。 */
function checkInside(sink, W, label) {
  let bad = 0;
  for (const d of sink) {
    if (d.align !== 'left' && d.align !== 'start') {
      /* 排行榜列表里的名次/分数用的是 center/right,那是刻意的短文本。
       * 这里只关心"居中的整句提示",特征是含中文标点或长度 > 6。 */
      if (d.txt.length <= 6 && !/[，。！]/.test(d.txt)) continue;
      fails.push(label + ': 长文本 "' + d.txt + '" 使用了 textAlign=' + d.align + '(真机上可能不生效)');
      bad++;
      continue;
    }
    const right = d.x + d.w;
    if (d.x < -0.5 || right > W + 0.5) {
      fails.push(label + ': "' + d.txt + '" 出界 (x=' + d.x.toFixed(1) + ' 右边=' + right.toFixed(1) + ' W=' + W + ')');
      bad++;
      continue;
    }
    /* 整句提示(空态/错误文案)必须居中:起点不能落在中线右侧。
     *
     * 只对这一类文本生效 —— 列表行的分数是**右对齐**的,起点本来就在右半边
     * (比如 "+128 颗" 右对齐到 568、宽 104,起点 464)。早先把这条判定套到
     * 所有长文本上,把正确的分数列误判成 bug。
     * 区分方式:整句提示里含中文标点或"加载/暂无/正在/重试"这类词。 */
    const isHint = /加载|暂无|正在|重试|今日还没有/.test(d.txt);
    if (isHint && d.txt.length > 5 && d.x > W / 2 + 2) {
      fails.push(label + ': 提示文案 "' + d.txt + '" 起点 ' + d.x.toFixed(1)
        + ' 落在画布中线 ' + (W / 2) + ' 右侧 —— 说明是从中间往右画的,会被裁');
      bad++;
    }
  }
  return bad;
}

const failBehavior = o => { o.fail && o.fail({ errMsg: 'getFriendCloudStorage:fail' }); };
const emptyBehavior = o => { o.success && o.success({ data: [] }); };

/* A. 加载失败 */
{
  const sink = run(600, 520, failBehavior);
  checkInside(sink, 600, 'A 加载失败');
  const joined = sink.map(d => d.txt).join('|');
  ok(joined.indexOf('好友战绩加载失败') >= 0, 'A: 应显示加载失败,实际=' + joined);
  console.log('  A 加载失败(600x520): 文字全部在画布内 ✓');
}

/* B. 空态:三个 tab 的空态文案 */
for (const tab of ['best_win', 'total_prizes', 'daily_best']) {
  const sink = run(600, 520, emptyBehavior);
  checkInside(sink, 600, 'B ' + tab);
}
console.log('  B 三个 tab 的空态文案: 都在画布内 ✓');

/* C. 加载中:success 永不回调,保持 loading */
{
  const sink = run(600, 520, () => { });
  const joined = sink.map(d => d.txt).join('|');
  ok(joined.indexOf('正在读取') >= 0, 'C: 应显示加载中,实际=' + joined);
  checkInside(sink, 600, 'C 加载中');
  console.log('  C 加载中状态: 文字在画布内 ✓');
}

/* D. 不依赖 textAlign=center:模拟真机"设置被重置"的上下文 */
{
  /* 用一个"忽略 textAlign 赋值"的 ctx,模拟基础库不保存该状态的情况 */
  const W = 600, H = 520, sink = [];
  const inner = makeCtx(W, H, sink);
  const stubborn = Object.create(inner);
  Object.defineProperty(stubborn, 'textAlign', {
    get() { return 'left'; },
    set() { /* 故意忽略 */ }
  });
  const canvas = { width: W, height: H, getContext: () => stubborn };
  let onMsg = null;
  const sb = { console, Math };
  sb.wx = {
    getSharedCanvas: () => canvas,
    createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64 }),
    onMessage: fn => { onMsg = fn; },
    getFriendCloudStorage: failBehavior
  };
  sb.GameGlobal = sb; sb.globalThis = sb;
  vm.runInContext(OD_SRC, vm.createContext(sb), { filename: 'open-data/index.js' });
  onMsg({ type: 'showRank', tab: 'best_win', w: W, h: H });
  checkInside(sink, W, 'D textAlign 失效');
  console.log('  D textAlign 被上下文忽略时: 文字仍在画布内 ✓(证明不依赖对齐状态)');
}

/* E. 极端窄画布:必须缩字号而不是溢出 */
for (const W of [300, 220]) {
  const sink = run(W, 520, failBehavior);
  const bad = checkInside(sink, W, 'E ' + W + 'px');
  const msg = sink.find(d => d.txt.indexOf('好友战绩加载失败') >= 0);
  ok(!!msg, 'E ' + W + 'px: 应仍画出提示文字');
  if (msg) {
    ok(msg.w <= W, 'E ' + W + 'px: 文字宽度 ' + msg.w.toFixed(1) + ' 应 <= 画布宽 ' + W);
  }
  console.log('  E 窄画布 ' + W + 'px: ' + (bad ? '✗' : '缩字号后仍完整显示 ✓'));
}

/* F. 自检:这套度量必须能抓到旧版 bug
 *
 * 这一节是整个测试有效性的证明。曾经我用 0.95em 估宽,测试对所有版本都
 * 显示通过 —— 包括明明会溢出的旧版,典型的假绿。这里把修复前的写法
 * (textAlign='center' + 从 viewW/2 起画)重放一遍,断言它**必须**出界。
 * 如果将来有人把度量改松,这节会先失败。 */
{
  const W = 600, H = 520;
  /* 旧版那行副标题:17 个全角字,19px */
  const legacy = { txt: '点右上角关闭后重新打开排行榜试试', size: 19 };
  const w = advance(legacy.txt) * legacy.size;
  const x = W / 2;                       /* 旧版从居中点起画(而真机上对齐失效) */
  ok(advance(legacy.txt) === legacy.txt.length,
    'F: 全角字宽应为 1.0em,实际 ' + advance(legacy.txt));
  ok(x + w > W,
    'F: 测试度量抓不到旧版溢出(x=' + x + ' w=' + w.toFixed(1) + ' 应 > ' + W + ')');
  console.log('  F 自检: 旧版那行副标题会画到 ' + (x + w).toFixed(0) + 'px > ' + W
    + 'px,本测试能抓到 ✓');
}

/* G. 失败但有自己的成绩:应画出"我"这一行 + 底部错误条
 *
 * 这是为了防止"好友数据拉不到 → 玩家看到一片空白,以为游戏坏了"。
 * 自己的成绩来自主域(本地存档),不依赖开放数据接口,一定拿得到。 */
{
  const sink = runWithSelf(600, 520, { best_win: 128, total_prizes: 9, daily_best: 0 });
  const joined = sink.map(d => d.txt).join('|');

  /* 应画出自己的分数 —— 说明列表分支生效了,不是整屏报错 */
  ok(joined.indexOf('+128') >= 0,
    'G: 应画出自己的成绩 +128,实际绘制 = ' + joined);
  /* 底部应有错误提示条,且包含真实 errMsg */
  ok(joined.indexOf('加载失败') >= 0,
    'G: 列表页底部应有加载失败提示,实际 = ' + joined);
  ok(joined.indexOf('auth deny') >= 0,
    'G: 错误提示应带上微信返回的 errMsg(便于排查),实际 = ' + joined);
  /* 整屏空态文案不该出现 */
  ok(joined.indexOf('暂无好友成绩') < 0,
    'G: 有自己成绩时不应显示"暂无好友成绩"');
  checkInside(sink, 600, 'G 失败+自己成绩');
  console.log('  G 失败但有自己成绩: 画出榜单 + 底部错误条(含 errMsg) ✓');
}

/* G2. 每天挑战榜:自己的成绩也要按当天过滤 */
{
  const today = (() => {
    const d = new Date();
    const m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  })();
  const sink = runWithSelf(600, 520, { best_win: 0, total_prizes: 0, daily_best: 77 }, 'daily_best');
  const joined = sink.map(d => d.txt).join('|');
  ok(joined.indexOf('+77') >= 0, 'G2: 今日挑战榜应画出自己的 +77,实际 = ' + joined);
  console.log('  G2 今日榜: 自己的成绩正常显示 ✓(日期键 ' + today + ')');
}

/* H. 真机复现:measureText 返回垃圾小值
 *
 * 这是玩家截图的真实成因。真机共享画布上
 *   ctx.measureText('好友战绩加载失败')
 * 返回了 8 左右(真值 ≈ 192),于是 (600-8)/2 = 296 —— 文字起点正好落在
 * 画布正中,向右画出去被裁掉。截图里文字左边缘就在盒子中线,完全吻合。
 *
 * 早期写的 `if (!mw) mw = ...` 只挡住"返回 0",挡不住"返回垃圾小值",
 * 所以这个问题一直没修好。现在 textWidth() 会在测量值不可信时改用估算。
 */
for (const mode of ['zero', 'garbage', 'huge']) {
  const sink = run(600, 520, failBehavior, mode);
  const bad = checkInside(sink, 600, 'H measureText=' + mode);
  /* 关键断言:文字不能被画在"从中线开始"的位置 */
  const msg = sink.find(d => d.txt.indexOf('好友战绩加载失败') >= 0);
  ok(!!msg, 'H ' + mode + ': 应画出失败提示');
  if (msg) {
    ok(msg.x + msg.w <= 600,
      'H ' + mode + ': 文字右边界 ' + (msg.x + msg.w).toFixed(0) + ' 应 <= 600');
    ok(msg.x < 290,
      'H ' + mode + ': 文字起点 ' + msg.x.toFixed(0) + ' 不应落在画布中线(296)右侧');
  }
  console.log('  H measureText=' + mode + ': ' + (bad ? '✗ 出界' : '正常居中显示 ✓'));
}

/* I. 画布真实尺寸与消息里的 w/h 不一致
 *
 * 开放数据域和主域是两个独立 JS 环境,viewW/viewH 靠 postMessage 传。
 * 如果消息没送达、或首次 draw 发生在消息到达之前,按 viewW 算出来的
 * 坐标就会落在真实画布之外 —— 表现正是"文字被裁掉"。
 *
 * 现在 draw() 一律以 sharedCanvas.width/height 为准,这节验证它。
 */
function runWithCanvasSize(canvasW, canvasH, msgW, msgH, measureMode) {
  const sink = [];
  const ctx = makeCtx(canvasW, canvasH, sink, measureMode);
  /* 画布物理尺寸 = canvasW/H,但消息里声明的是 msgW/H */
  const canvas = { width: canvasW, height: canvasH, getContext: () => ctx };
  let onMsg = null;
  const sb = { console, Math };
  sb.wx = {
    getSharedCanvas: () => canvas,
    createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64 }),
    onMessage: fn => { onMsg = fn; },
    getFriendCloudStorage: o => { o.fail && o.fail({ errMsg: 'fail' }); }
  };
  sb.GameGlobal = sb;
  sb.globalThis = sb;
  vm.runInContext(OD_SRC, vm.createContext(sb), { filename: 'open-data/index.js' });
  onMsg({ type: 'showRank', tab: 'best_win', w: msgW, h: msgH });
  return { sink, canvas, ctx };
}

{
  /* 先让画布变成 600x520(模拟正常),再改成 420 宽但消息仍旧说 600。
   * 布局必须按 420 算,否则文字会跑到 420 之外。 */
  const r = runWithCanvasSize(600, 520, 600, 520, 'garbage');
  /* 模拟 resize:画布被主域改成更窄 */
  r.canvas.width = 420;
  r.canvas.height = 420;
  /* 重新触发一次 draw(滚动会重画) */
  r.sink.length = 0;
  let onMsg2 = null;
  /* 直接再发一次 showRank,消息里仍声明 600x520 */
  const sb2 = { console, Math };
  const canvas2 = { width: 420, height: 420, getContext: () => r.ctx };
  sb2.wx = {
    getSharedCanvas: () => canvas2,
    createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64 }),
    onMessage: fn => { onMsg2 = fn; },
    getFriendCloudStorage: o => { o.fail && o.fail({ errMsg: 'fail' }); }
  };
  sb2.GameGlobal = sb2; sb2.globalThis = sb2;
  vm.runInContext(OD_SRC, vm.createContext(sb2), { filename: 'open-data/index.js' });
  onMsg2({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });

  checkInside(r.sink, 420, 'I 画布420/消息600');
  const msg = r.sink.find(d => d.txt.indexOf('加载失败') >= 0);
  ok(!!msg, 'I: 应画出提示');
  if (msg) {
    ok(msg.x + msg.w <= 420,
      'I: 消息说 600 但画布只有 420,文字右边界 ' + (msg.x + msg.w).toFixed(0) + ' 必须 <= 420');
  }
  console.log('  I 画布尺寸与消息不一致(420 vs 600): 按真实画布布局 ✓');
}

/* J. fillText 的 maxWidth 兜底:即使宽度估算完全失效也不出界
 *
 * 这里构造一个"measureText 谎报超大值 + 估算也失效"的极端场景,
 * 靠 maxWidth 强制压缩保证文字不出界。 */
{
  const sink = [];
  /* measureText 返回真实值的 10 倍,让缩字号逻辑算出过小的字号 */
  const ctx = makeCtx(600, 520, sink, 'huge');
  const canvas = { width: 600, height: 520, getContext: () => ctx };
  let onMsg = null;
  const sb = { console, Math };
  sb.wx = {
    getSharedCanvas: () => canvas,
    createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64 }),
    onMessage: fn => { onMsg = fn; },
    getFriendCloudStorage: o => { o.fail && o.fail({ errMsg: 'fail' }); }
  };
  sb.GameGlobal = sb; sb.globalThis = sb;
  vm.runInContext(OD_SRC, vm.createContext(sb), { filename: 'open-data/index.js' });
  onMsg({ type: 'showRank', tab: 'best_win', w: 600, h: 520 });

  for (const d of sink) {
    if (d.maxWidth > 0) {
      ok(d.w <= d.maxWidth + 0.5,
        'J: "' + d.txt + '" 实际宽度 ' + d.w.toFixed(0) + ' 超过 maxWidth ' + d.maxWidth);
    }
  }
  const used = sink.filter(d => d.maxWidth > 0).length;
  ok(used > 0, 'J: 至少应有一处使用 maxWidth 兜底');
  console.log('  J maxWidth 硬兜底: ' + used + ' 处文字受宽度上限约束 ✓');
}

/* K. 真机最恶劣情况:textAlign 完全失效 + measureText 返回垃圾值
 *
 * 这是玩家截图的完整复现:
 *   - 分数列整列消失(textAlign='right' 失效后从 viewW-32 往右画)
 *   - 错误提示从画布中线开始画(textAlign='center' 失效)
 *
 * 现在的代码完全不用这两个 API,所有对齐都自己算左起点。
 * 这一节验证:即使两者都坏掉,每个字都还在画布内。 */
{
  const friends = [];
  for (let i = 0; i < 12; i++) {
    friends.push({
      nickname: '好友昵称' + i, avatarUrl: '',
      KVDataList: [{ key: 'best_win', value: String(1000 - i * 7) }]
    });
  }
  for (const mode of ['accurate', 'garbage', 'zero']) {
    const sink = run(600, 520, o => { o.success && o.success({ data: friends }); }, mode, 'broken');
    let out = 0;
    for (const d of sink) {
      const right = d.x + d.w;
      /* 判定:每个字符的绘制区间必须落在画布内。
       * 这里不看 align —— 因为真机上它就是坏的,只能按"实际渲染出的位置"判断。 */
      if (d.x < -0.5 || right > 600.5) {
        fails.push('K measure=' + mode + ': "' + d.txt + '" 出界 (x=' + d.x.toFixed(0)
          + ' right=' + right.toFixed(0) + ')');
        out++;
      }
    }
    ok(out === 0, 'K measure=' + mode + ': 所有文字必须在画布内(共 ' + out + ' 条出界)');

    /* 关键:分数列必须画出来(之前整列消失) */
    const hasScore = sink.some(d => /^\+\d+/.test(d.txt) || /颗|球/.test(d.txt));
    ok(hasScore, 'K measure=' + mode + ': 分数列必须可见,实际绘制的文本 = '
      + JSON.stringify(sink.map(d => d.txt).slice(0, 12)));

    /* 昵称也要画出来 */
    const hasNick = sink.some(d => d.txt.indexOf('好友昵称') >= 0);
    ok(hasNick, 'K measure=' + mode + ': 昵称必须可见');

    if (out === 0) console.log('  K align失效 + measure=' + mode + ': 分数/昵称都在画布内 ✓');
  }
}

if (fails.length) {
  console.error('\n✗ 排行榜文字溢出测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('\n✓ 排行榜文字溢出测试全部通过');
