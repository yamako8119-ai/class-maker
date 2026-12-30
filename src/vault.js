/* 작업 내용을 비밀번호로 암호화한다. PBKDF2-SHA256 → AES-256-GCM (브라우저 내장 기능) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Vault = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const ITERATIONS = 600000;
  const toB64 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
  const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  async function deriveKey(password, salt, iterations) {
    const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function seal(data, password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt, ITERATIONS);
    const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data)));
    return JSON.stringify({ app: 'class-maker', version: 1, iterations: ITERATIONS, salt: toB64(salt), iv: toB64(iv), body: toB64(new Uint8Array(body)) });
  }
  /** 이 프로그램이 저장한 파일이 맞는지. 비밀번호를 묻기 전에 본다. */
  function read(text) {
    let f = null;
    try { f = JSON.parse(text); } catch (e) { console.error('작업 파일 읽기 실패', e); }
    if (!f || f.app !== 'class-maker' || f.version !== 1 || !(f.iterations > 0 && f.iterations <= 5000000)) return null;
    return f;
  }
  /** 비밀번호가 다르거나 파일이 바뀌었으면 예외가 난다. */
  async function unseal(file, password) {
    const key = await deriveKey(password, fromB64(file.salt), file.iterations);
    const body = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(file.iv) }, key, fromB64(file.body));
    return JSON.parse(new TextDecoder().decode(body));
  }
  return { seal, read, unseal };
});
