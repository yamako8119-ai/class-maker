// src의 파일들을 HTML 하나로 합친다. 외부 통신은 CSP로 막는다.
'use strict';
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, 'src', f), 'utf8').replace(/\r\n/g, '\n');
const hash = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;

const font = (name, file) => `@font-face { font-family: '${name}'; font-weight: 100 900; src: url(data:font/woff2;base64,${fs.readFileSync(path.join(root, 'src/assets', file)).toString('base64')}) format('woff2'); }\n`;
const css = font('Pretendard', 'pretendard.woff2') + font('Icons', 'icons.woff2') + read('style.css'), engine = read('engine.js'), roster = read('roster.js'), vault = read('vault.js'), xlsx = read('xlsx.js'), xlsxRead = read('xlsx-read.js'), demo = read('demo.js'), app = `const ICONS = ${JSON.stringify(JSON.parse(read('assets/icons.json')))};\n${read('app.js')}`;
function page() {
  const scripts = [engine, roster, vault, xlsx, xlsxRead, demo, app];
for (const js of scripts) if (/<\/script|<!--/i.test(js)) throw new Error('스크립트 안에 HTML 태그로 읽힐 글자가 있습니다.');
// 허용하는 것은 이 파일 안의 스크립트·스타일, 계산용 Worker, 같은 주소에 있는 사용법 영상뿐이다
const csp = [
  "default-src 'none'", `script-src ${scripts.map(hash).join(' ')}`, `style-src ${hash(css)}`,
  'worker-src blob:', 'font-src data:', "media-src 'self'", "img-src 'self'", "connect-src 'none'", "form-action 'none'", "base-uri 'none'",
].join('; ');
return `<!DOCTYPE html>
<!-- 글꼴 Pretendard: Copyright (c) 2021, Kil Hyung-jin, SIL Open Font License 1.1 (https://openfontlicense.org) / 아이콘 Material Symbols: Google, Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0) -->
<html lang="ko">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width">
<title>반편성</title>
<style>${css}</style>
</head>
<body>
<header class="header-bar"><div class="header-left" id="mark"></div><div class="row" id="file"></div></header>
<div id="main"><nav class="tabs" id="tabs"></nav><main class="content" id="content"></main></div>
<script id="engine">${engine}</script>
${scripts.slice(1).map((js) => `<script>${js}</script>`).join('\n')}
</body>
</html>
`;
}
const out = path.join(root, 'dist');
fs.mkdirSync(out, { recursive: true });
const html = page(), file = '반편성 프로그램.html';
fs.writeFileSync(path.join(out, file), html);
console.log(`dist/${file} ${(html.length / 1024).toFixed(0)}KB`);
