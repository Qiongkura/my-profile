/* 共享画布尺寸失配时的纠偏 回归测试
 *
 * 现场反推(玩家真机截图):
 *   贴图框 600×520,共享画布却是 600×875,内容按 875 排版后被
 *   drawImage 压了 0.594 倍 —— 行距 94 变 55.8,字又矮又宽。
 *
 * 关键认知:"把画布 set 成 600×520" 这一步在真机上不一定成功。
 * 所以纠偏责任放在**主域**:用 9 参数 drawImage 只采样声明的
 * 左上角 boxW×boxH 区域,画布再大也不会被拉伸。
 *
 * 本测试覆盖两层:
 *   第一层(开放数据域) resize 不生效时布局仍按目标尺寸算
 *     A. 画布锁死在 600×875,showRank 声明 600×520
 *     B. 名次/分数坐标必须落在 520 的目标高度内(不是 875)
 *     C. 分数列仍然画在右侧(不因画布变大而漂移)
 *
 *   第二层(主域) 采样区域必须是声明尺寸而非整张画布
 *     D. 画布 600×875 + 声明 600×520 → 采样 sw×sh = 600×520
 *     E. 画布比声明还小时 → 采样收窄到画布尺寸,不能采到空白
 *
 * 用法: node tools/test-rank-resize-fail.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

/* ================= 第一层:开放数据域 ================= */
const OD_SRC = fs.readFileSync(path.join(ROOT, 'src', 'open-data', 'index.js'), 'utf8');

function bootOD(opts) {
  const { lockW, lockH, locked, msgW, msgH } = opts;
  const sink = [];
  let _w = lockW, _h = lockH;

  const canvas = {};
  Object.defineProperty(canvas, 'width', { get: () => _w, set: v => { if (!locked) _w = v; } });
  Object.defineProperty(canvas, 'height', { get: () => _h, set: v => { if (!locked) _h = v; } });

  const ctx = new Proxy({}, {
    get(t, k) {
      if (k === 'canvas') return canvas;
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'fillText') return (txt, x, y) => { sink.push({ t: String(txt), x, y }); };
      return () => { };
    },
    set(t, k, v) { t[k] = v; return true; }
  });
  canvas.getContext = () => ctx;

  let onMsg = null;
  const sb = { console, Math, Date };
  sb.wx = {
    getSharedCanvas: () => canvas,
    createImage: () => ({ set src(v) { }, get src() { return ''; }, width: 64, height: 64 }),
    onMessage: fn => { onMsg = fn; },
    getFriendCloudStorage: o => {
      o.success && o.success({
        data: [
          { nickname: '甲', avatarUrl: '', KVDataList: [{ key: 'best_win', value: '128' }] },
          { nickname: '乙', avatarUrl: '', KVDataList: [{ key: 'best_win', value: '96' }] }
        ]
      });
    }
  };
  sb.GameGlobal = sb; sb.globalThis = sb;
  vm.runInContext(OD_SRC, vm.createContext(sb), { filename: 'open-data/index.js' });
  onMsg({ type: 'showRank', tab: 'best_win', w: msgW, h: msgH });
  return { canvas, sink, size: () => ({ w: _w, h: _h }) };
}

/* A. 前提:画布确实锁死 */
{
  const h = bootOD({ lockW: 600, lockH: 875, locked: true, msgW: 600, msgH: 520 });
  const s = h.size();
  ok(s.w === 600 && s.h === 875, 'A: 前提是画布锁死在 600×875,实际 ' + s.w + '×' + s.h);
  console.log('  A resize 失效:画布停在 600×875 ✓');
}

/* B. 布局必须按 520 目标高度,不能按 875 */
{
  const h = bootOD({ lockW: 600, lockH: 875, locked: true, msgW: 600, msgH: 520 });
  const rows = h.sink.filter(s => /^\d+$/.test(s.t));
  ok(rows.length > 0, 'B: 应画出名次数字');
  const maxY = Math.max.apply(null, rows.map(r => r.y));
  ok(maxY < 520, 'B: 行坐标必须落在 520 内(按目标尺寸布局),实际最大 y=' + maxY);
  console.log('  B 布局仍按 600×520 目标尺寸 ✓ (最大行 y=' + maxY.toFixed(0) + ')');
}

/* C. 分数列仍在右侧,不因画布变大漂移出界 */
{
  const h = bootOD({ lockW: 600, lockH: 875, locked: true, msgW: 600, msgH: 520 });
  const scores = h.sink.filter(s => /\+128/.test(s.t));
  ok(scores.length > 0, 'C: 应画出分数 +128 颗');
  if (scores.length) {
    const sc = scores[0];
    /* drawRight(viewW-32=568) → 左起点 = 568 - 文本宽,必须 < 568 */
    ok(sc.x < 568, 'C: 分数左起点必须 < 568,实际 ' + sc.x.toFixed(1));
    ok(sc.x > 380, 'C: 分数应靠右(左起点 > 380),实际 ' + sc.x.toFixed(1));
  }
  console.log('  C 分数列仍靠右 ✓' + (scores.length ? ' x=' + scores[0].x.toFixed(0) : ''));
}

/* ================= 第二层:主域采样区域 ================= */

/* 从 ui.js 里提取 renderRank 的采样逻辑,做等价断言。
 *
 * 直接跑整个 renderRank 需要完整 game 对象和上百个绘制调用,成本高收益低;
 * 这里复刻那三行采样代码,并保证与源码一致(下面的正则自检防止漂移)。 */
function sampleOf(canvasW, canvasH, boxW, boxH) {
  const kk = Math.min(canvasW / boxW, canvasH / boxH);
  const sw = Math.min(canvasW, Math.round(boxW * kk));
  const sh = Math.min(canvasH, Math.round(boxH * kk));
  return { sw, sh };
}

/* 自检:源码里必须用 9 参数 drawImage,且采样区域按等比缩放算
 * (k = min(画布/目标),与开放数据域同一公式 —— 不传消息,各算一遍) */
const UISrc = fs.readFileSync(path.join(ROOT, 'src', 'game', 'ui.js'), 'utf8');
{
  const m = UISrc.match(/ctx\.drawImage\(sc,\s*0,\s*0,\s*sw,\s*sh,\s*bx,\s*by,\s*boxW,\s*boxH\)/);
  ok(!!m, '自检: ui.js 必须用 9 参数 drawImage(sc, 0,0,sw,sh, bx,by,boxW,boxH)');
  const km = UISrc.match(/var kk = Math\.min\(sc\.width \/ boxW, sc\.height \/ boxH\)/);
  const swm = UISrc.match(/var sw = Math\.min\(sc\.width, Math\.round\(boxW \* kk\)\)/);
  const shm = UISrc.match(/var sh = Math\.min\(sc\.height, Math\.round\(boxH \* kk\)\)/);
  ok(!!km, '自检: 缩放系数必须按 min(画布宽/目标宽, 画布高/目标高) 算');
  ok(!!swm && !!shm, '自检: 采样区域必须按 kk 缩放后再取 min(画布)');
  if (m && km && swm && shm) console.log('  自检 ui.js 等比缩放采样代码一致 ✓');
}

/* D. 画布 875,声明 520 → 只采 600×520 */
{
  const s = sampleOf(600, 875, 600, 520);
  ok(s.sw === 600 && s.sh === 520,
    'D: 画布 600×875 + 声明 600×520 → 采样应 600×520,实际 ' + s.sw + '×' + s.sh);
  console.log('  D 画布 875 高 → 只采样 520 高 ✓');
}

/* E. 画布比声明小 → 按统一 k 收窄采样,不采空白 */
{
  const s = sampleOf(600, 300, 600, 520);
  const k = Math.min(600 / 600, 300 / 520);
  const expSw = Math.min(600, Math.round(600 * k));
  const expSh = Math.min(300, Math.round(520 * k));
  ok(s.sw === expSw && s.sh === expSh,
    'E: 画布 600×300 → 等比采样应为 ' + expSw + '×' + expSh + ',实际 ' + s.sw + '×' + s.sh);
  console.log('  E 画布更小 → 等比采样 ' + s.sw + '×' + s.sh + ' ✓');
}

if (fails.length) {
  console.error('\n✗ 尺寸失配纠偏测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('\n✓ 尺寸失配纠偏测试全部通过');
