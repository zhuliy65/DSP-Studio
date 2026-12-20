/**
 * Node 环境加载核心算法库（浏览器中按同样顺序用 <script> 引入）。
 * 用法：const DSP = require('./src/core/index.node.js');
 */
'use strict';
const ORDER = ['complex', 'cexpr', 'sequence', 'dft', 'fft', 'conv', 'window', 'poly', 'zsys', 'iir', 'fir', 'exam'];
ORDER.forEach(name => { try { require('./' + name + '.js'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND' || !String(e.message).includes(name + '.js')) throw e; } });
module.exports = globalThis.DSP;
