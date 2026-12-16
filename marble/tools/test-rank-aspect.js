/* 排行榜「被压扁」回归测试
 *
 * 玩家截图:排行榜能出数据了,但每一行都是扁的,文字又矮又宽。
 *
 * 根因:共享画布的尺寸和主域贴图区域(boxW × boxH)宽高比不一致,
 * drawImage 会把画布拉伸到 boxW × boxH —— 纵向压缩就表现为"压扁"。
 * 具体到代码,是 draw() 曾经反过来读 sharedCanvas.height 做布局:
 * 画布残留一个更高的尺寸(846),于是内容按 846 高排版(能塞 9 行),
 * 再被压进 520 高的画框,压缩 1.63 倍。
 *
 *   A. 画布尺寸必须等于主域声明的尺寸(不是反过来)
 *   B. 画布残留脏尺寸时,draw 会把它纠正回去
 *   C. resize 消息能正确改变画布尺寸
 *   D. 行数不能超过画布高度能容纳的数量(压扁的直接表征)
 *
 * 用法: node tools/test-rank-aspect.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const OD_SRC = fs.readFileSync(path.join(ROOT, 'src', 'open-data', 'index.js'), 'utf8');
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

function makeCtx(sink) {
  return new Proxy({}, {
    get(t, k) {
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'fillText') return (txt) => { sink.push(String(txt)); };
      if (k === 'canvas') return { width: 0, height: 0 };
      return () => { };
    },
    set(t, k, v) { t[k] = v; return true; }
  });
}

/* canvasH: 画布初始(可能残留的脏)尺寸
 * msgW/msgH: 主域消息里声明的尺寸 */
function boot(canvasW, canvasH, msgW, msgH, friends) {
  const sink = [];
  const canvas = { width: canvasW, height: canvasH, getContext: () => makeCtx(sink) };
  let onMsg = null;
  const sb = { console, Math };
  sb.wx = {
    getSharedCanvas: () => canvas,
    createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64 }),
    onMessage: fn => { onMsg = fn; },
    getFriendCloudStorage: o => { o.success && o.success({ data: friends || [] }); }
  };
  sb.GameGlobal = sb;
  sb.globalThis = sb;
  vm.runInContext(OD_SRC, vm.createContext(sb), { filename: 'open-data/index.js' });
  onMsg({ type: 'showRank', tab: 'best_win', w: msgW, h: msgH });
  return { canvas, sink, onMsg: m => onMsg(m) };
}

/* A. 画布尺寸跟主域声明走 */
{
  const h = boot(600, 520, 600, 520, []);
  ok(h.canvas.width === 600 && h.canvas.height === 520,
    'A: 画布应为 600x520,实际 ' + h.canvas.width + 'x' + h.canvas.height);
  console.log('  A 画布 = 声明尺寸 (600x520) ✓');
}

/* B. 画布有脏尺寸时必须被纠正 */
{
  /* 模拟真机:画布残留 600x846,主域说 600x520 */
  const h = boot(600, 846, 600, 520, []);
  ok(h.canvas.height === 520,
    'B: 画布残留 846 高时必须纠正为 520,实际 ' + h.canvas.height);
  ok(h.canvas.width === 600, 'B: 宽度应为 600,实际 ' + h.canvas.width);
  console.log('  B 脏画布尺寸(846)被纠正为 520 ✓');
}

/* C. resize 消息生效 */
{
  const h = boot(600, 520, 600, 520, []);
  h.onMsg({ type: 'resize', w: 600, h: 460 });
  ok(h.canvas.height === 460,
    'C: resize 后画布高应为 460,实际 ' + h.canvas.height);
  h.onMsg({ type: 'resize', w: 540, h: 460 });
  ok(h.canvas.width === 540, 'C: resize 后画布宽应为 540,实际 ' + h.canvas.width);
  console.log('  C resize 消息正确改变画布尺寸 ✓');
}

/* D. 行数不能超过画布能容纳的数量
 *
 * 这是压扁的直接表征:如果一屏画的行数 × (行高+间距) 已经超过画布高度,
 * 说明布局用的是更大的高度,内容必然被压缩。 */
{
  const rowH = 84, gap = 10, pad = 14;
  for (const H of [400, 460, 520, 600]) {
    const friends = [];
    for (let i = 0; i < 20; i++) {
      friends.push({
        nickname: 'F' + i, avatarUrl: '',
        KVDataList: [{ key: 'best_win', value: String(100 - i) }]
      });
    }
    const h = boot(600, 300, 600, H, friends);   /* 画布故意先给错的 300 */
    ok(h.canvas.height === H,
      'D H=' + H + ': 画布高应被纠正为 ' + H + ',实际 ' + h.canvas.height);

    /* 数一数画出了几行:每行会画一次名次数字 "1" "2" ... */
    const rows = h.sink.filter(t => /^\d+$/.test(t)).length;
    const capacity = Math.max(1, Math.floor((H - pad * 2 + gap) / (rowH + gap)));
    /* 允许比容量多 1 行:滚动到中间时底部那行可能只露出一部分,
     * 那是正常的裁剪(画布高度是对的),不是压扁。
     * 真正的压扁是"一屏画的行数远超容量",比如 520 高画 9 行。 */
    ok(rows <= capacity + 1,
      'D H=' + H + ': 画了 ' + rows + ' 行,但画布最多容纳 ' + (capacity + 1)
      + ' 行 —— 说明排版高度超过画布,会被压扁');
    console.log('  D H=' + H + ': 画 ' + rows + ' 行 / 上限 ' + (capacity + 1) + ' ✓');
  }
}

if (fails.length) {
  console.error('\n✗ 排行榜宽高比测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('\n✓ 排行榜宽高比测试全部通过');
