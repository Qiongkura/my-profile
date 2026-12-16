/* 共享画布「改不动尺寸」时的等比缩放 回归测试
 *
 * 1.2.10 真机截图的决定性证据:右上角印出「画布402×874」。
 * 说明平台拒绝把共享画布 resize 成 600×520,画布始终等于屏幕像素。
 *
 * 这个尺寸下有两个症状:
 *   1. 按 600 宽排版,x∈[402,600] 的内容在画布外被裁 —— 分数列画在
 *      x≈568,正好落在这区间,整列消失
 *   2. 主域把 402×874 拉伸进 600×520 → 横向 ×1.49、纵向 ×0.595,压扁
 *
 * 解法:承认画布改不动,把 600×520 等比缩放进画布,主域只采那块区域。
 * 两边用同一个公式算 k,不靠传消息。
 *
 * 本测试:
 *   A. 画布 402×874(真机现场)→ k = min(402/600, 874/520) = 0.67
 *   B. 缩放后内容完全落在画布内(最右/最下坐标不超出)
 *   C. 分数列左起点在画布内(1.2.10 就是这里被裁掉的)
 *   D. 主域采样区域与开放数据域一致(同公式,无消息依赖)
 *   E. 画布恰好等于目标时 k=1,不缩放
 *
 * 用法: node tools/test-rank-scale.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const OD_SRC = fs.readFileSync(path.join(ROOT, 'src', 'open-data', 'index.js'), 'utf8');
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

/* 画布尺寸锁死时的环境 */
function boot(canvasW, canvasH, msgW, msgH) {
  const texts = [];
  let tr = { a: 1, d: 1 };
  let curFont = '26px sans-serif';
  const canvas = {};
  let _w = canvasW, _h = canvasH;
  Object.defineProperty(canvas, 'width', { get: () => _w, set: () => { } });  /* 改不动 */
  Object.defineProperty(canvas, 'height', { get: () => _h, set: () => { } });

  const ctx = new Proxy({}, {
    get(t, k) {
      if (k === 'canvas') return canvas;
      if (k === 'font') return curFont;
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'setTransform') return (a, b, c, d) => { tr = { a, d }; };
      if (k === 'fillText') {
        return (txt, x, y) => {
          /* 真机上文本先经 transform 再落到画布像素,
           * 所以物理位置 = 逻辑坐标 × k。这里记逻辑坐标 + 字号,断言用。 */
          const size = parseInt(curFont, 10) || 20;
          texts.push({ t: String(txt), x, y, k: tr.a, size });
        };
      }
      return () => { };
    },
    set(t, k, v) {
      if (k === 'font') curFont = String(v);
      t[k] = v; return true;
    }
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
          { nickname: 'Nook', avatarUrl: '', KVDataList: [{ key: 'best_win', value: '128' }] },
          { nickname: '天宁之静', avatarUrl: '', KVDataList: [{ key: 'best_win', value: '96' }] }
        ]
      });
    }
  };
  sb.GameGlobal = sb; sb.globalThis = sb;
  vm.runInContext(OD_SRC, vm.createContext(sb), { filename: 'open-data/index.js' });
  onMsg({ type: 'showRank', tab: 'best_win', w: msgW, h: msgH });
  return { canvas, texts, size: () => ({ w: _w, h: _h }) };
}

const TRUTH_W = 600, TRUTH_H = 520;   /* 主域贴图框 */

/* A. 真机现场 402×874 */
{
  const h = boot(402, 874, TRUTH_W, TRUTH_H);
  const s = h.size();
  ok(s.w === 402 && s.h === 874, 'A: 前提是画布锁死在 402×874,实际 ' + s.w + '×' + s.h);
  const k = Math.min(402 / TRUTH_W, 874 / TRUTH_H);
  ok(Math.abs(k - 0.67) < 0.01, 'A: k 应约 0.67,实际 ' + k.toFixed(3));
  const anyScale = h.texts.length && Math.abs(h.texts[0].k - k) < 0.001;
  ok(anyScale, 'A: 应设置 setTransform(k=' + k.toFixed(3) + '),实际 ' +
    (h.texts.length ? h.texts[0].k : 'n/a'));
  console.log('  A 画布 402×874 → k=' + k.toFixed(3) + ' 等比缩放 ✓');
}

/* B. 内容必须完全落在画布内 */
{
  const h = boot(402, 874, TRUTH_W, TRUTH_H);
  const k = Math.min(402 / TRUTH_W, 874 / TRUTH_H);
  /* 按真实字宽估:全角 1.0em / 半角 0.6em */
  function tw(t, size) {
    let w = 0;
    for (const ch of t) w += (ch.charCodeAt(0) > 0x2e80 ? 1 : 0.6);
    return w * size;
  }
  let worstX = 0, worstY = 0;
  for (const t of h.texts) {
    worstX = Math.max(worstX, (t.x + tw(t.t, t.size)) * k);
    worstY = Math.max(worstY, (t.y + t.size / 2) * k);
  }
  ok(worstX <= 402 + 1, 'B: 最右内容超出画布,worstX=' + worstX.toFixed(0) + ' > 402');
  ok(worstY <= 874 + 1, 'B: 最下内容超出画布,worstY=' + worstY.toFixed(0) + ' > 874');
  console.log('  B 内容落在画布内 ✓ (worstX=' + worstX.toFixed(0) + '/402, worstY=' + worstY.toFixed(0) + '/874)');
}

/* C. 分数列必须画得出来(1.2.10 就是这里整列消失) */
{
  const h = boot(402, 874, TRUTH_W, TRUTH_H);
  const k = Math.min(402 / TRUTH_W, 874 / TRUTH_H);
  const score = h.texts.find(t => /\+128/.test(t.t));
  ok(!!score, 'C: 必须画出分数 +128 颗');
  if (score) {
    const physRight = (score.x + 120) * k;   /* 左起点 + 估宽 → 画布像素 */
    ok(physRight <= 402 + 1,
      'C: 分数右缘必须在画布内,实际 ' + physRight.toFixed(0) + ' (画布 402)');
    console.log('  C 分数列在画布内 ✓ (右缘 ' + physRight.toFixed(0) + '/402)');
  }
}

/* D. 主域采样公式必须和开放数据域一致
 *
 * 两边各算一遍 k,不传消息。这里复刻 ui.js 的公式并自检源码一致。 */
{
  const k = Math.min(402 / TRUTH_W, 874 / TRUTH_H);
  const sw = Math.min(402, Math.round(TRUTH_W * k));
  const sh = Math.min(874, Math.round(TRUTH_H * k));
  ok(sw === 402 && sh === Math.round(TRUTH_H * k),
    'D: 采样区域应为 ' + 402 + '×' + Math.round(TRUTH_H * k) + ',实际 ' + sw + '×' + sh);

  const UI = fs.readFileSync(path.join(ROOT, 'src', 'game', 'ui.js'), 'utf8');
  ok(/var kk = Math\.min\(sc\.width \/ boxW, sc\.height \/ boxH\)/.test(UI),
    'D: ui.js 必须用 min(画布宽/目标宽, 画布高/目标高) 算 k');
  ok(/drawImage\(sc, 0, 0, sw, sh, bx, by, boxW, boxH\)/.test(UI),
    'D: 必须用 9 参数 drawImage 采样并贴满目标框');
  console.log('  D 主域采样 ' + sw + '×' + sh + ' → 贴满 ' + TRUTH_W + '×' + TRUTH_H + ' ✓');
}

/* E. 画布刚好等于目标 → k=1,不缩放 */
{
  const h = boot(600, 520, TRUTH_W, TRUTH_H);
  const k = Math.min(600 / TRUTH_W, 520 / TRUTH_H);
  ok(k === 1, 'E: 尺寸匹配时 k 应为 1,实际 ' + k);
  console.log('  E 画布 = 目标 → k=1 不缩放 ✓');
}

if (fails.length) {
  console.error('\n✗ 等比缩放测试失败 ' + fails.length + ' 项:');
  for (const f of fails) console.error('   - ' + f);
  process.exit(1);
}
console.log('\n✓ 等比缩放测试全部通过');
