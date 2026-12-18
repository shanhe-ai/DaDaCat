'use strict';
// Mac 虚拟键码 → 浏览器的 KeyboardEvent.code（页面只认这个）。键码看的是键在键盘上的位置，和输入法、布局没关系。
// 不认识的键码返回 null，不传给页面。
const T = {};
const list = (codes, nums) => codes.forEach((c, i) => { T[nums[i]] = c; });
const letters = { A: 0, S: 1, D: 2, F: 3, H: 4, G: 5, Z: 6, X: 7, C: 8, V: 9, B: 11, Q: 12, W: 13, E: 14, R: 15, Y: 16, T: 17, O: 31, U: 32, I: 34, P: 35, L: 37, J: 38, K: 40, N: 45, M: 46 };
for (const [c, n] of Object.entries(letters)) T[n] = 'Key' + c;
list(['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((d) => 'Digit' + d), [18, 19, 20, 21, 23, 22, 26, 28, 25, 29]);
list(['Equal', 'Minus', 'BracketRight', 'BracketLeft', 'Enter', 'Quote', 'Semicolon', 'Backslash', 'Comma', 'Slash', 'Period', 'Tab', 'Space', 'Backquote', 'Backspace', 'Escape', 'IntlBackslash'],
  [24, 27, 30, 33, 36, 39, 41, 42, 43, 44, 47, 48, 49, 50, 51, 53, 10]);
list(['MetaRight', 'MetaLeft', 'ShiftLeft', 'CapsLock', 'AltLeft', 'ControlLeft', 'ShiftRight', 'AltRight', 'ControlRight'], [54, 55, 56, 57, 58, 59, 60, 61, 62]);
list(Array.from({ length: 20 }, (_, i) => 'F' + (i + 1)), [122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111, 105, 107, 113, 106, 64, 79, 80, 90]);
list(['NumpadDecimal', 'NumpadMultiply', 'NumpadAdd', 'NumLock', 'NumpadDivide', 'NumpadEnter', 'NumpadSubtract', 'NumpadEqual'], [65, 67, 69, 71, 75, 76, 78, 81]);
list([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => 'Numpad' + d), [82, 83, 84, 85, 86, 87, 88, 89, 91, 92]);
list(['Insert', 'Home', 'PageUp', 'Delete', 'End', 'PageDown', 'ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'ContextMenu'], [114, 115, 116, 117, 119, 121, 123, 124, 125, 126, 110]);
module.exports = { toCode: (n) => T[n] || null, table: T };
