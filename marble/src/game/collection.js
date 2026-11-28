/* 弹弹弹珠吧 - 玩具球图鉴与主题解锁系统 (命名空间: MG.collection)
 * - 12 款怀旧玻璃珠/玩具球图鉴,每次中奖自动抽取 1 款点亮
 * - 支持装备指定弹珠外观(纯程序化矢量绘制+离屏缓存,零额外图片包体)
 * - 支持礼品卡解锁额外机台配色主题(霓虹夜市 / 薄荷汽水)
 */
(function (root) {
  'use strict';
  var MG = root.MG || (root.MG = {});

  var ITEMS = [
    { id: 'cateye_sky', name: '清波猫眼', desc: '童年最经典的水蓝猫眼玻璃珠', color: '#60b8ff', accent: '#e3f4ff', pattern: 'cateye' },
    { id: 'cateye_mint', name: '青瓷猫眼', desc: '通透翠绿弯月内芯', color: '#56d4a4', accent: '#e2fff4', pattern: 'cateye' },
    { id: 'amber_glow', name: '琥珀流光', desc: '暖金蜜蜡波纹质感', color: '#f5a623', accent: '#fff2bd', pattern: 'swirl' },
    { id: 'sakura_glass', name: '樱花琉璃', desc: '淡粉琉璃封存落樱闪粉', color: '#ff8fb8', accent: '#fff0f6', pattern: 'sparkle' },
    { id: 'cobalt_china', name: '青花瓷珠', desc: '釉白底配靛蓝瓷环', color: '#3f6fd8', accent: '#f7f9ff', pattern: 'ceramic' },
    { id: 'star_nebula', name: '星夜银河', desc: '深紫夜空点缀金色星屑', color: '#6d5be6', accent: '#ffd966', pattern: 'sparkle' },
    { id: 'jade_orb', name: '翡翠玉珠', desc: '温润翠玉旋纹玻璃球', color: '#32a86e', accent: '#b9ffd4', pattern: 'swirl' },
    { id: 'coral_soda', name: '橘子汽水', desc: '气泡柑橘风味甜橙珠', color: '#ff7d4d', accent: '#fff0d6', pattern: 'cateye' },
    { id: 'chrome_steel', name: '冷冽钢珠', desc: '街机机台原配重金属滚珠', color: '#aeb9c4', accent: '#ffffff', pattern: 'metallic' },
    { id: 'gold_koi', name: '黄金锦鲤', desc: '赤金祥纹好运加持', color: '#f2b705', accent: '#ff5232', pattern: 'swirl' },
    { id: 'amethyst_prism', name: '紫晶幻彩', desc: '折射虹光的棱镜紫水晶', color: '#b478ff', accent: '#7ce8ff', pattern: 'prism' },
    { id: 'rainbow_king', name: '彩虹珠王', desc: '集齐百珠的传世虹彩弹珠', color: '#ff5f7e', accent: '#5fe3ff', pattern: 'prism' }
  ];

  var _platform = null;
  var _owned = {};
  var _equip = 'auto';
  var _themes = ['min', 'arcade'];

  function findItem(id) {
    for (var i = 0; i < ITEMS.length; i++) {
      if (ITEMS[i].id === id) return ITEMS[i];
    }
    return null;
  }

  function saveOwned() {
    if (_platform) _platform.storage.set('mm_col_owned', _owned);
  }

  function saveThemes() {
    if (_platform) _platform.storage.set('mm_themes_unlocked', _themes);
  }

  function pickWeightedItem() {
    var total = 0;
    var weights = [];
    var i;
    for (i = 0; i < ITEMS.length; i++) {
      var w = (_owned[ITEMS[i].id] || 0) === 0 ? 3 : 1;
      weights.push(w);
      total += w;
    }
    var r = Math.random() * total;
    for (i = 0; i < ITEMS.length; i++) {
      r -= weights[i];
      if (r <= 0) return ITEMS[i];
    }
    return ITEMS[ITEMS.length - 1];
  }

  function init(platform, legacyPrizeTotal) {
    _platform = platform;
    var rawOwned = platform ? platform.storage.get('mm_col_owned', null) : null;
    _owned = (rawOwned && typeof rawOwned === 'object') ? rawOwned : {};
    _equip = (platform && platform.storage.get('mm_col_equip', 'auto')) || 'auto';
    if (_equip !== 'auto' && !(_owned[_equip] > 0)) _equip = 'auto';

    var rawThemes = platform ? platform.storage.get('mm_themes_unlocked', null) : null;
    if (Array.isArray(rawThemes) && rawThemes.length) {
      _themes = rawThemes.slice();
    } else {
      _themes = ['min', 'arcade'];
    }
    if (_themes.indexOf('min') < 0) _themes.push('min');
    if (_themes.indexOf('arcade') < 0) _themes.push('arcade');

    /* 兼容旧版存档: 若玩家已有历史玩具球但图鉴为空, 自动按数量补抽点亮 */
    var hasAny = false;
    for (var k in _owned) {
      if (_owned[k] > 0) { hasAny = true; break; }
    }
    if (!hasAny && legacyPrizeTotal > 0) {
      var draws = Math.min(legacyPrizeTotal | 0, 20);
      for (var d = 0; d < draws; d++) {
        var it = pickWeightedItem();
        _owned[it.id] = (_owned[it.id] || 0) + 1;
      }
      saveOwned();
    }
  }

  function drawPrize() {
    var it = pickWeightedItem();
    var prev = _owned[it.id] || 0;
    _owned[it.id] = prev + 1;
    saveOwned();
    return { item: it, isNew: prev === 0, count: prev + 1 };
  }

  function items() { return ITEMS; }
  function getOwnedCount(id) { return _owned[id] || 0; }
  function unlockedCount() {
    var n = 0;
    for (var i = 0; i < ITEMS.length; i++) {
      if ((_owned[ITEMS[i].id] || 0) > 0) n++;
    }
    return n;
  }

  function getEquippedId() { return _equip; }
  function getEquippedItem() {
    if (_equip === 'auto' || !(_owned[_equip] > 0)) return null;
    return findItem(_equip);
  }

  function setEquipped(id) {
    if (id !== 'auto' && !(_owned[id] > 0)) return false;
    _equip = id;
    if (_platform) _platform.storage.set('mm_col_equip', _equip);
    return true;
  }

  function getBallAppearance(skinIdx, tints) {
    var eq = getEquippedItem();
    if (eq) return eq;
    var arr = tints || ['#7ec8ff', '#ff9ecb', '#b5e8a0', '#ffd966', '#c9a8ff', '#ff8a5c'];
    return {
      id: 'classic_' + (skinIdx % arr.length),
      color: arr[skinIdx % arr.length],
      accent: '#ffffff',
      pattern: 'classic'
    };
  }

  function isThemeUnlocked(id) {
    if (id === 'min' || id === 'arcade') return true;
    return _themes.indexOf(id) >= 0;
  }

  function unlockTheme(id) {
    if (_themes.indexOf(id) < 0) {
      _themes.push(id);
      saveThemes();
    }
  }

  MG.collection = {
    init: init,
    items: items,
    drawPrize: drawPrize,
    getOwnedCount: getOwnedCount,
    unlockedCount: unlockedCount,
    getEquippedId: getEquippedId,
    getEquippedItem: getEquippedItem,
    setEquipped: setEquipped,
    getBallAppearance: getBallAppearance,
    isThemeUnlocked: isThemeUnlocked,
    unlockTheme: unlockTheme
  };
})(typeof GameGlobal !== 'undefined' ? GameGlobal : (typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this)));
