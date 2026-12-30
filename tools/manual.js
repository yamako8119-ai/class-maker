// docs/사용설명서.html을 크롬(없으면 엣지)으로 인쇄해 dist/사용설명서.pdf를 만든다. 나눠 줄 zip은 사용자가 직접 묶는다.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const root = path.join(__dirname, '..');
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((f) => fs.existsSync(f));
if (!chrome) throw new Error('설명서를 PDF로 만들 크롬이나 엣지가 없습니다.');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'class-maker-')), pdf = path.join(temp, 'manual.pdf');
try {
  execFileSync(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${temp}`, '--no-pdf-header-footer', `--print-to-pdf=${pdf}`, pathToFileURL(path.join(root, 'docs/사용설명서.html')).href], { stdio: 'ignore', timeout: 60000 });
  // 설명서를 열어 둔 채면 여기서 EBUSY로 멈춘다. 옛 파일은 그대로 남는다
  fs.writeFileSync(path.join(root, 'dist/사용설명서.pdf'), fs.readFileSync(pdf));
  console.log('dist/사용설명서.pdf');
} finally { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
