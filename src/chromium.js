import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SEARCH_NAMES = [
  'chromium',
  'chromium-browser',
  'google-chrome',
  'google-chrome-stable',
  'chrome',
  'chromium.exe',
  'chrome.exe',
];

const UNIX_SEARCH_PATHS = [
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/local/bin/google-chrome',
];

function windowsSearchPaths(env = process.env) {
  const programFiles = env.PROGRAMFILES || 'C:\\Program Files';
  const programFilesX86 = env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
  const localAppData = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return [
    path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(programFiles, 'Chromium', 'Application', 'chrome.exe'),
    path.join(localAppData, 'Chromium', 'Application', 'chrome.exe'),
  ];
}

function normalizePath(value) {
  const trimmed = value?.trim();
  if (!trimmed) {
    return '';
  }
  return trimmed.replace(/^['"]+|['"]+$/g, '');
}

function which(command, env = process.env) {
  const lookups =
    process.platform === 'win32'
      ? [
          [path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'where.exe'), [command]],
          ['where', [command]],
          ['which', [command]],
        ]
      : [['which', [command]]];

  for (const [bin, args] of lookups) {
    try {
      const output = execFileSync(bin, args, { encoding: 'utf8', env }).trim();
      const first = output
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find(Boolean);
      if (first) {
        return first;
      }
    } catch {
      // Try the next lookup.
    }
  }
  return '';
}

export function resolveChromiumExecutable(env = process.env) {
  const fromEnv = normalizePath(env.CHROMIUM_PATH);
  if (fromEnv && fs.existsSync(fromEnv)) {
    return fromEnv;
  }

  for (const name of SEARCH_NAMES) {
    const found = which(name, env);
    if (found) {
      return found;
    }
  }

  const candidates = UNIX_SEARCH_PATHS.concat(windowsSearchPaths(env));
  return candidates.find((file) => fs.existsSync(file)) || '';
}

function prependPath(dir, env) {
  env.PATH = `${dir}${path.delimiter}${env.PATH || ''}`;
  process.env.PATH = env.PATH;
}

function exposeViaSymlink(executable, env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mrstudios-chromium-'));
  fs.symlinkSync(executable, path.join(dir, 'chromium'));
  prependPath(dir, env);
  return executable;
}

function cmdEscape(filePath) {
  return filePath.replace(/[&|<>^]/g, '^$&');
}

function exposeViaWindowsShim(executable, env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mrstudios-chromium-'));
  const escaped = cmdEscape(executable);
  // aternos-unofficial-api runs `which chromium` and uses stdout as Puppeteer's
  // executablePath. Symlinking chrome.exe fails on Windows with EPERM (needs
  // admin or Developer Mode). Copying chrome.exe alone also fails at launch
  // because Chrome loads DLLs from the install folder. Point `which chromium`
  // at the real chrome.exe instead.
  const script = [
    '@echo off',
    'if /I "%~1"=="chromium" goto :chrome',
    'if /I "%~1"=="chromium.exe" goto :chrome',
    'where %* 2>nul',
    'exit /b %ERRORLEVEL%',
    ':chrome',
    `echo ${escaped}`,
    'exit /b 0',
    '',
  ].join('\r\n');
  fs.writeFileSync(path.join(dir, 'which.cmd'), script);
  prependPath(dir, env);
  return executable;
}

export function ensureChromiumOnPath(env = process.env, { platform = process.platform } = {}) {
  if (which('chromium', env)) {
    return which('chromium', env);
  }

  const executable = resolveChromiumExecutable(env);
  if (!executable) {
    throw new Error(
      'No se encontró Chromium. El cliente no oficial de Aternos lo necesita. En Ubuntu: sudo apt-get install -y chromium. En Windows: instala Chrome y define CHROMIUM_PATH con la ruta a chrome.exe.',
    );
  }

  if (platform === 'win32') {
    return exposeViaWindowsShim(executable, env);
  }

  return exposeViaSymlink(executable, env);
}
