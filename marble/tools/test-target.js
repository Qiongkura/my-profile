'use strict';

const path = require('path');

const ROOT = path.join(__dirname, '..');
const requestedTarget = String(process.env.MG_TEST_TARGET || 'src').trim().toLowerCase();
const TARGET = requestedTarget || 'src';

function getTargetDir(target) {
  if (target === 'src') return ROOT;
  if (target === 'wx' || target === 'douyin') return path.join(ROOT, 'dist', target);
  throw new Error(`Invalid MG_TEST_TARGET=${JSON.stringify(target)}; expected src, wx, or douyin`);
}

const DIR = getTargetDir(TARGET);

function resolveDir(override) {
  return override ? path.resolve(override) : DIR;
}

module.exports = { ROOT, TARGET, DIR, resolveDir };
