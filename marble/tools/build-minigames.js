/* 构建微信小游戏 + 抖音小游戏目录(纯 Node + ffmpeg)
 * 运行: node tools/build-minigames.js
 * 产出: dist/wx/   → 微信开发者工具导入
 *       dist/douyin/ → 抖音开发者工具导入
 *
 * 要点:
 *   - 主包只含代码与音效(<4MB 限制);全部 BGM 压成 56k 单声道放进两个分包
 *   - music.js 里的音乐路径在构建时改写为分包路径 assets/bgm/X → bgmN/X
 *   - 微信包自动输出 openDataContext/index.js 并在 game.json 声明开放数据域
 *   - AppID 优先读取环境变量 / .env (WX_APPID / DY_APPID), 其次保留既有 dist 中的配置
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const FFMPEG = process.env.FFMPEG ||
  'C:/Users/Administrator/AppData/Roaming/DeepSeek Harness Desktop/ffmpeg.exe';

const PKG1 = ['01-ievan', '03-ode', '06-zuixuan', '07-pingguo'];
const PKG2 = ['02-canon', '04-cancan', '05-twinkle'];
const MAX_PKG_BYTES = 4 * 1024 * 1024;
const pkgOf = {};

function parseEnvFile(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    out[m[1]] = v;
  }
  return out;
}

const envVars = Object.assign(
  {},
  parseEnvFile(path.resolve(ROOT, '..', '..', 'marble-machine', '.env')),
  parseEnvFile(path.join(ROOT, '.env')),
  process.env
);

function copyFile(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

/* 开发者工具的编译缓存按「秒级 mtime」判定文件是否变化。整个构建通常在同一秒内
 * 写完,若与上一次构建落在同一秒,缓存不会失效 → 磁盘是新代码,预览却仍是旧编译产物。
 *
 * 加固点:utimesSync 写下去的 ns 精度会被文件系统取整到整秒,所以时间戳必须
 * 向上取整到整秒再加 1 秒,而不是直接用 Date.now()。实测旧写法会出现
 * mtime 与 stamp 只差 908ms、落在同一秒的情况,缓存键就重复了。 */
const STAMP_FILE = path.join(ROOT, '.build-stamp');
function stampFiles(dest) {
  let prev = 0;
  try {
    prev = Number(fs.readFileSync(STAMP_FILE, 'utf8')) || 0;
  } catch (e) { }
  /* 整秒对齐 + 1 秒,并保证严格大于上次,时钟回拨也不会倒退 */
  const nowSec = Math.floor(Date.now() / 1000) * 1000;
  const stamp = Math.max(nowSec + 1000, prev + 1000);
  const when = new Date(stamp);
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else fs.utimesSync(p, when, when);
    }
  })(dest);
  fs.writeFileSync(STAMP_FILE, String(stamp));
}

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else copyFile(s, d);
  }
}

function dirSize(p) {
  let n = 0;
  if (!fs.existsSync(p)) return 0;
  for (const f of fs.readdirSync(p)) {
    const fp = path.join(p, f);
    n += fs.statSync(fp).isDirectory() ? dirSize(fp) : fs.statSync(fp).size;
  }
  return n;
}

/* 1. 解析 game.js 的 require 顺序(入口事实来源) */
const entrySrc = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
const mods = [];
for (const m of entrySrc.matchAll(/require\('([^']+)'\)/g)) mods.push(m[1]);
if (!mods.length) {
  console.error('未能从根目录 game.js 解析出 require 列表');
  process.exit(1);
}

/* 2. 读取 AppID (环境变量/.env → 既有 dist 目录 project.config.json → 占位符) */
function readSavedAppid(plat, envKey, fallback) {
  if (envVars[envKey]) return envVars[envKey];
  try {
    const c = JSON.parse(fs.readFileSync(path.join(DIST, plat, 'project.config.json'), 'utf8'));
    if (c.appid && c.appid !== 'touristappid' && c.appid.indexOf('xxxx') < 0) return c.appid;
  } catch (e) { }
  return fallback;
}
const savedWxAppid = readSavedAppid('wx', 'WX_APPID', 'touristappid');
const savedDyAppid = readSavedAppid('douyin', 'DY_APPID', 'ttxxxxxxxxxxxxxxxx');

const bgmSrc = path.join(ROOT, 'assets', 'bgm');
const bgmTmp = path.join(DIST, '_bgm');
try { fs.rmSync(DIST, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); }
catch (e) {
  console.log('dist 被占用 → 原地覆盖模式');
}
fs.mkdirSync(bgmTmp, { recursive: true });
const tryRm = function (p2) { try { fs.rmSync(p2, { recursive: true, force: true }); } catch (e) { } };

for (const name of PKG1.concat(PKG2)) {
  const out = path.join(bgmTmp, name + '.m4a');
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y',
    '-i', path.join(bgmSrc, name + '.m4a'),
    '-ac', '1', '-b:a', '56k', '-c:a', 'aac', out]);
  pkgOf[name] = PKG1.indexOf(name) >= 0 ? 'bgm1' : 'bgm2';
}

/* 3. music.js 路径改写:assets/bgm/X.m4a → bgmN/X.m4a */
let musicSrc = fs.readFileSync(path.join(ROOT, 'src', 'game', 'music.js'), 'utf8');
for (const name of Object.keys(pkgOf)) {
  musicSrc = musicSrc.split('assets/bgm/' + name + '.m4a').join(pkgOf[name] + '/' + name + '.m4a');
}

/* 3.5 版本号注入
 *
 * 构建时把 config.js 里的 VERSION/BUILD_AT 重写成实际版本 + 构建时刻。
 * 版本号优先取环境变量 MG_VERSION(upload 脚本会传 --version),否则从
 * package.version 或上次构建继承 —— 宁可显示"未标注"也不要显示错误的号。
 *
 * 关键:注入到 dist 的副本里,不动 src。src 里保持 'dev',浏览器调试时
 * 一眼能看出"这是源码直跑,不是构建产物"。 */
function buildStamp(version) {
  const d = new Date();
  const p2 = n => (n < 10 ? '0' + n : '' + n);
  return p2(d.getMonth() + 1) + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes());
}
const MG_VERSION = (envVars.MG_VERSION || '').trim() || 'unversioned';
const MG_BUILD_AT = buildStamp();
let configSrc = fs.readFileSync(path.join(ROOT, 'src', 'game', 'config.js'), 'utf8');
const injected = configSrc
  .replace(/VERSION:\s*'[^']*'/, "VERSION: '" + MG_VERSION + "'")
  .replace(/BUILD_AT:\s*'[^']*'/, "BUILD_AT: '" + MG_BUILD_AT + "'");
if (injected === configSrc) {
  console.error('版本号注入失败:config.js 里找不到 VERSION/BUILD_AT 字段');
  process.exit(1);
}
configSrc = injected;
console.log('版本注入: v' + MG_VERSION + ' · ' + MG_BUILD_AT);

/* 4. 组装单平台目录 */
function buildPlatform(plat, extraFiles, opts) {
  opts = opts || {};
  const dest = path.join(DIST, plat);
  fs.mkdirSync(dest, { recursive: true });
  for (const rel of mods) {
    let code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    if (rel.indexOf('music.js') >= 0) code = musicSrc;
    if (rel.indexOf('config.js') >= 0) code = configSrc;
    fs.mkdirSync(path.dirname(path.join(dest, rel)), { recursive: true });
    fs.writeFileSync(path.join(dest, rel), code);
  }
  copyDir(path.join(ROOT, 'assets'), path.join(dest, 'assets'));
  tryRm(path.join(dest, 'assets', 'bgm'));

  copyDir(bgmTmp, path.join(dest, 'bgm1'));
  copyDir(bgmTmp, path.join(dest, 'bgm2'));
  for (const name of PKG1.concat(PKG2)) {
    const targetPkg = PKG1.indexOf(name) >= 0 ? 'bgm1' : 'bgm2';
    const otherPkg = targetPkg === 'bgm1' ? 'bgm2' : 'bgm1';
    tryRm(path.join(dest, otherPkg, name + '.m4a'));
  }
  fs.writeFileSync(path.join(dest, 'bgm1', 'game.js'), '/* BGM 分包入口(音频资源) */\n');
  fs.writeFileSync(path.join(dest, 'bgm2', 'game.js'), '/* BGM 分包入口(音频资源) */\n');

  if (opts.openDataSrc && fs.existsSync(opts.openDataSrc)) {
    copyFile(opts.openDataSrc, path.join(dest, 'openDataContext', 'index.js'));
  }

  for (const f of Object.keys(extraFiles)) {
    fs.writeFileSync(path.join(dest, f), extraFiles[f]);
  }

  stampFiles(dest);

  const bgm1Bytes = dirSize(path.join(dest, 'bgm1'));
  const bgm2Bytes = dirSize(path.join(dest, 'bgm2'));
  const totalBytes = dirSize(dest);
  const mainBytes = totalBytes - bgm1Bytes - bgm2Bytes;

  if (mainBytes >= MAX_PKG_BYTES || bgm1Bytes >= MAX_PKG_BYTES || bgm2Bytes >= MAX_PKG_BYTES) {
    console.error(plat + ' 包体积超出 4MB 限制!', { mainBytes, bgm1Bytes, bgm2Bytes });
    process.exit(1);
  }

  const fmt = b => (b / 1048576).toFixed(2);
  console.log(plat + ' → ' + dest + '  总 ' + fmt(totalBytes) + 'MB | 主包 ' + fmt(mainBytes) + 'MB | 分包 ' + fmt(bgm1Bytes) + '/' + fmt(bgm2Bytes) + 'MB');
}

/* 5. 微信 */
buildPlatform('wx', {
  'game.js': '/* 弹弹珠机 - 微信小游戏入口 */\n' + mods.map(rel => "require('" + (rel.slice(0, 2) === './' ? rel : './' + rel) + "');").join('\n') + '\n',
  'game.json': JSON.stringify({
    deviceOrientation: 'portrait',
    showStatusBar: false,
    openDataContext: 'openDataContext',
    subpackages: [{ name: 'bgm1', root: 'bgm1' }, { name: 'bgm2', root: 'bgm2' }]
  }, null, 2),
  'project.config.json': JSON.stringify({
    description: '弹弹珠机 - 微信小游戏',
    compileType: 'game',
    appid: savedWxAppid,
    projectname: 'marble-machine',
    libVersion: 'latest',
    setting: { es6: true, minified: true, urlCheck: false, ignoreUploadUnusedFiles: true }
  }, null, 2)
}, { openDataSrc: path.join(ROOT, 'src', 'open-data', 'index.js') });

/* 6. 抖音 */
buildPlatform('douyin', {
  'game.js': '/* 弹弹珠机 - 抖音小游戏入口 */\n' + mods.map(rel => "require('" + (rel.slice(0, 2) === './' ? rel : './' + rel) + "');").join('\n') + '\n',
  'game.json': JSON.stringify({
    deviceOrientation: 'portrait',
    showStatusBar: false,
    subpackages: [{ name: 'bgm1', root: 'bgm1' }, { name: 'bgm2', root: 'bgm2' }]
  }, null, 2),
  'project.config.json': JSON.stringify({
    miniprogramRoot: './',
    compileType: 'game',
    appid: savedDyAppid,
    projectName: 'marble-machine',
    setting: { es6: true, minified: true }
  }, null, 2)
});

/* 7. 清理压缩临时目录 */
fs.rmSync(bgmTmp, { recursive: true, force: true });
console.log('完成。用对应开发者工具打开 dist/wx 或 dist/douyin 预览上传。');
