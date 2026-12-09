import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ensureChromiumOnPath, resolveChromiumExecutable } from '../src/chromium.js';

test('resolveChromiumExecutable finds a browser in this environment', () => {
  const found = resolveChromiumExecutable();
  assert.ok(found, 'expected Chromium or Chrome to be installed in the test VM');
  assert.equal(fs.existsSync(found), true);
});

test('ensureChromiumOnPath makes `chromium` resolvable', () => {
  const executable = ensureChromiumOnPath();
  const which = execFileSync('which', ['chromium'], { encoding: 'utf8' }).trim();
  assert.ok(which);
  assert.equal(fs.existsSync(executable), true);
});

test('resolveChromiumExecutable uses CHROMIUM_PATH even when quoted', () => {
  const fake = path.join(os.tmpdir(), `quoted-chrome-${process.pid}.exe`);
  fs.writeFileSync(fake, '');
  try {
    const found = resolveChromiumExecutable({ CHROMIUM_PATH: `"${fake}"` });
    assert.equal(found, fake);
  } finally {
    fs.unlinkSync(fake);
  }
});

test('ensureChromiumOnPath on Windows uses chrome.exe directly without a symlink', () => {
  const fake = path.join(os.tmpdir(), `chrome-fake-${process.pid}.exe`);
  fs.writeFileSync(fake, '');
  const originalPath = process.env.PATH;
  try {
    const env = {
      ...process.env,
      PATH: path.join(os.tmpdir(), 'no-such-bin'),
      CHROMIUM_PATH: fake,
    };
    const executable = ensureChromiumOnPath(env, { platform: 'win32' });
    assert.equal(executable, fake);

    const shimDir = env.PATH.split(path.delimiter)[0];
    const whichCmd = path.join(shimDir, 'which.cmd');
    assert.equal(fs.existsSync(whichCmd), true);
    const body = fs.readFileSync(whichCmd, 'utf8');
    assert.match(body, /chrome-fake-/);
    assert.equal(fs.existsSync(path.join(shimDir, 'chromium')), false);
    assert.throws(() => fs.lstatSync(path.join(shimDir, 'chromium')), /ENOENT/);
  } finally {
    process.env.PATH = originalPath;
    fs.unlinkSync(fake);
  }
});

test('ensureChromiumOnPath still symlinks on Unix when chromium is not on PATH', () => {
  const fake = path.join(os.tmpdir(), `google-chrome-${process.pid}`);
  fs.writeFileSync(fake, '#!/bin/sh\n', { mode: 0o755 });
  const originalPath = process.env.PATH;
  try {
    const env = {
      ...process.env,
      PATH: path.join(os.tmpdir(), 'no-such-bin'),
      CHROMIUM_PATH: fake,
    };
    const executable = ensureChromiumOnPath(env, { platform: 'linux' });
    assert.equal(executable, fake);

    const shimDir = env.PATH.split(path.delimiter)[0];
    const link = path.join(shimDir, 'chromium');
    assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
    assert.equal(fs.realpathSync(link), fs.realpathSync(fake));
  } finally {
    process.env.PATH = originalPath;
    fs.unlinkSync(fake);
  }
});
