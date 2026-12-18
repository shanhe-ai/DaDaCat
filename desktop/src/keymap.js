'use strict';
// libuiohook 的键码（三个平台同一套）→ 浏览器的 KeyboardEvent.code（页面只认这个）。
// 不认识的键码返回 null，不传给页面。
const T = {};
const put = (code, ...nums) => { for (const n of nums) T[n] = code; };
'1234567890'.split('').forEach((d, i) => put('Digit' + d, 0x02 + i));
const rows = [['QWERTYUIOP', 0x10], ['ASDFGHJKL', 0x1e], ['ZXCVBNM', 0x2c]];
for (const [s, n] of rows) s.split('').forEach((c, i) => put('Key' + c, n + i));
for (let i = 0; i < 10; i++) put('F' + (i + 1), 0x3b + i);
put('F11', 0x57); put('F12', 0x58); put('F13', 0x5b); put('F14', 0x5c); put('F15', 0x5d);
for (let i = 0; i < 9; i++) put('F' + (16 + i), 0x63 + i);
put('Escape', 0x01); put('Backquote', 0x29); put('Minus', 0x0c); put('Equal', 0x0d); put('Backspace', 0x0e); put('Tab', 0x0f);
put('CapsLock', 0x3a); put('BracketLeft', 0x1a); put('BracketRight', 0x1b); put('Backslash', 0x2b); put('Semicolon', 0x27); put('Quote', 0x28);
put('Enter', 0x1c); put('Comma', 0x33); put('Period', 0x34); put('Slash', 0x35); put('Space', 0x39); put('IntlBackslash', 0x0e46);
put('PrintScreen', 0x0e37); put('ScrollLock', 0x46); put('Pause', 0x0e45);
put('Insert', 0x0e52); put('Delete', 0x0e53); put('Home', 0x0e47); put('End', 0x0e4f); put('PageUp', 0x0e49); put('PageDown', 0x0e51);
put('ArrowUp', 0xe048); put('ArrowLeft', 0xe04b); put('ArrowRight', 0xe04d); put('ArrowDown', 0xe050);
put('NumLock', 0x45); put('NumpadDivide', 0x0e35); put('NumpadMultiply', 0x37); put('NumpadSubtract', 0x4a); put('NumpadEqual', 0x0e0d);
put('NumpadAdd', 0x4e); put('NumpadEnter', 0x0e1c);
// 小键盘：NumLock 开着是 0x4f 这一组；Windows 上 NumLock 关着时是 0xee00 | 同一个数
for (const [d, n] of [[1, 0x4f], [2, 0x50], [3, 0x51], [4, 0x4b], [5, 0x4c], [6, 0x4d], [7, 0x47], [8, 0x48], [9, 0x49], [0, 0x52]]) put('Numpad' + d, n, 0xee00 | n);
put('NumpadDecimal', 0x53, 0xee53); put('Numpad5', 0xe04c); // 最后一个 = VC_CLEAR（Windows 上 NumLock 关着的 5）
put('ShiftLeft', 0x2a); put('ShiftRight', 0x36); put('ControlLeft', 0x1d); put('ControlRight', 0x0e1d);
put('AltLeft', 0x38); put('AltRight', 0x0e38); put('MetaLeft', 0x0e5b); put('MetaRight', 0x0e5c); put('ContextMenu', 0x0e5d);
// Mac 外接键盘的 NumLock 位置是 Clear，也走 0x45，够用
module.exports = { toCode: (n) => T[n] || null, table: T };
