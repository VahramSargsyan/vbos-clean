// MAT-01 standard one-shot migration compiler; no I/O, no database connection, no runtime route.
// Canonical source base 8b6b61e1ba6ba74328c71dfd16bef4ef4dc51077. Exact source slices from original importer/guard/connector;
// only execution host and approval model change. Never execute plans without exact owner authorization.
// SHA-256 implementation: js-sha256 0.11.1, commit 7912494a5ae277660131557401b91f11f47c96d2, MIT; see adjacent license.
const sha256=(()=>{const module={exports:{}};const window=undefined,self=undefined,process=undefined,global=undefined,define=undefined,require=undefined;
/**
 * [js-sha256]{@link https://github.com/emn178/js-sha256}
 *
 * @version 0.11.1
 * @author Chen, Yi-Cyuan [emn178@gmail.com]
 * @copyright Chen, Yi-Cyuan 2014-2025
 * @license MIT
 */
/*jslint bitwise: true */
(function () {
  'use strict';

  var ERROR = 'input is invalid type';
  var WINDOW = typeof window === 'object';
  var root = WINDOW ? window : {};
  if (root.JS_SHA256_NO_WINDOW) {
    WINDOW = false;
  }
  var WEB_WORKER = !WINDOW && typeof self === 'object';
  var NODE_JS = !root.JS_SHA256_NO_NODE_JS && typeof process === 'object' && process.versions && process.versions.node && process.type != 'renderer';
  if (NODE_JS) {
    root = global;
  } else if (WEB_WORKER) {
    root = self;
  }
  var COMMON_JS = !root.JS_SHA256_NO_COMMON_JS && typeof module === 'object' && module.exports;
  var AMD = typeof define === 'function' && define.amd;
  var ARRAY_BUFFER = !root.JS_SHA256_NO_ARRAY_BUFFER && typeof ArrayBuffer !== 'undefined';
  var HEX_CHARS = '0123456789abcdef'.split('');
  var EXTRA = [-2147483648, 8388608, 32768, 128];
  var SHIFT = [24, 16, 8, 0];
  var K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  var OUTPUT_TYPES = ['hex', 'array', 'digest', 'arrayBuffer'];

  var blocks = [];

  if (root.JS_SHA256_NO_NODE_JS || !Array.isArray) {
    Array.isArray = function (obj) {
      return Object.prototype.toString.call(obj) === '[object Array]';
    };
  }

  if (ARRAY_BUFFER && (root.JS_SHA256_NO_ARRAY_BUFFER_IS_VIEW || !ArrayBuffer.isView)) {
    ArrayBuffer.isView = function (obj) {
      return typeof obj === 'object' && obj.buffer && obj.buffer.constructor === ArrayBuffer;
    };
  }

  var createOutputMethod = function (outputType, is224) {
    return function (message) {
      return new Sha256(is224, true).update(message)[outputType]();
    };
  };

  var createMethod = function (is224) {
    var method = createOutputMethod('hex', is224);
    if (NODE_JS) {
      method = nodeWrap(method, is224);
    }
    method.create = function () {
      return new Sha256(is224);
    };
    method.update = function (message) {
      return method.create().update(message);
    };
    for (var i = 0; i < OUTPUT_TYPES.length; ++i) {
      var type = OUTPUT_TYPES[i];
      method[type] = createOutputMethod(type, is224);
    }
    return method;
  };

  var nodeWrap = function (method, is224) {
    var crypto = require('crypto')
    var Buffer = require('buffer').Buffer;
    var algorithm = is224 ? 'sha224' : 'sha256';
    var bufferFrom;
    if (Buffer.from && !root.JS_SHA256_NO_BUFFER_FROM) {
      bufferFrom = Buffer.from;
    } else {
      bufferFrom = function (message) {
        return new Buffer(message);
      };
    }
    var nodeMethod = function (message) {
      if (typeof message === 'string') {
        return crypto.createHash(algorithm).update(message, 'utf8').digest('hex');
      } else {
        if (message === null || message === undefined) {
          throw new Error(ERROR);
        } else if (message.constructor === ArrayBuffer) {
          message = new Uint8Array(message);
        }
      }
      if (Array.isArray(message) || ArrayBuffer.isView(message) ||
        message.constructor === Buffer) {
        return crypto.createHash(algorithm).update(bufferFrom(message)).digest('hex');
      } else {
        return method(message);
      }
    };
    return nodeMethod;
  };

  var createHmacOutputMethod = function (outputType, is224) {
    return function (key, message) {
      return new HmacSha256(key, is224, true).update(message)[outputType]();
    };
  };

  var createHmacMethod = function (is224) {
    var method = createHmacOutputMethod('hex', is224);
    method.create = function (key) {
      return new HmacSha256(key, is224);
    };
    method.update = function (key, message) {
      return method.create(key).update(message);
    };
    for (var i = 0; i < OUTPUT_TYPES.length; ++i) {
      var type = OUTPUT_TYPES[i];
      method[type] = createHmacOutputMethod(type, is224);
    }
    return method;
  };

  function Sha256(is224, sharedMemory) {
    if (sharedMemory) {
      blocks[0] = blocks[16] = blocks[1] = blocks[2] = blocks[3] =
        blocks[4] = blocks[5] = blocks[6] = blocks[7] =
        blocks[8] = blocks[9] = blocks[10] = blocks[11] =
        blocks[12] = blocks[13] = blocks[14] = blocks[15] = 0;
      this.blocks = blocks;
    } else {
      this.blocks = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    }

    if (is224) {
      this.h0 = 0xc1059ed8;
      this.h1 = 0x367cd507;
      this.h2 = 0x3070dd17;
      this.h3 = 0xf70e5939;
      this.h4 = 0xffc00b31;
      this.h5 = 0x68581511;
      this.h6 = 0x64f98fa7;
      this.h7 = 0xbefa4fa4;
    } else { // 256
      this.h0 = 0x6a09e667;
      this.h1 = 0xbb67ae85;
      this.h2 = 0x3c6ef372;
      this.h3 = 0xa54ff53a;
      this.h4 = 0x510e527f;
      this.h5 = 0x9b05688c;
      this.h6 = 0x1f83d9ab;
      this.h7 = 0x5be0cd19;
    }

    this.block = this.start = this.bytes = this.hBytes = 0;
    this.finalized = this.hashed = false;
    this.first = true;
    this.is224 = is224;
  }

  Sha256.prototype.update = function (message) {
    if (this.finalized) {
      return;
    }
    var notString, type = typeof message;
    if (type !== 'string') {
      if (type === 'object') {
        if (message === null) {
          throw new Error(ERROR);
        } else if (ARRAY_BUFFER && message.constructor === ArrayBuffer) {
          message = new Uint8Array(message);
        } else if (!Array.isArray(message)) {
          if (!ARRAY_BUFFER || !ArrayBuffer.isView(message)) {
            throw new Error(ERROR);
          }
        }
      } else {
        throw new Error(ERROR);
      }
      notString = true;
    }
    var code, index = 0, i, length = message.length, blocks = this.blocks;
    while (index < length) {
      if (this.hashed) {
        this.hashed = false;
        blocks[0] = this.block;
        this.block = blocks[16] = blocks[1] = blocks[2] = blocks[3] =
          blocks[4] = blocks[5] = blocks[6] = blocks[7] =
          blocks[8] = blocks[9] = blocks[10] = blocks[11] =
          blocks[12] = blocks[13] = blocks[14] = blocks[15] = 0;
      }

      if (notString) {
        for (i = this.start; index < length && i < 64; ++index) {
          blocks[i >>> 2] |= message[index] << SHIFT[i++ & 3];
        }
      } else {
        for (i = this.start; index < length && i < 64; ++index) {
          code = message.charCodeAt(index);
          if (code < 0x80) {
            blocks[i >>> 2] |= code << SHIFT[i++ & 3];
          } else if (code < 0x800) {
            blocks[i >>> 2] |= (0xc0 | (code >>> 6)) << SHIFT[i++ & 3];
            blocks[i >>> 2] |= (0x80 | (code & 0x3f)) << SHIFT[i++ & 3];
          } else if (code < 0xd800 || code >= 0xe000) {
            blocks[i >>> 2] |= (0xe0 | (code >>> 12)) << SHIFT[i++ & 3];
            blocks[i >>> 2] |= (0x80 | ((code >>> 6) & 0x3f)) << SHIFT[i++ & 3];
            blocks[i >>> 2] |= (0x80 | (code & 0x3f)) << SHIFT[i++ & 3];
          } else {
            code = 0x10000 + (((code & 0x3ff) << 10) | (message.charCodeAt(++index) & 0x3ff));
            blocks[i >>> 2] |= (0xf0 | (code >>> 18)) << SHIFT[i++ & 3];
            blocks[i >>> 2] |= (0x80 | ((code >>> 12) & 0x3f)) << SHIFT[i++ & 3];
            blocks[i >>> 2] |= (0x80 | ((code >>> 6) & 0x3f)) << SHIFT[i++ & 3];
            blocks[i >>> 2] |= (0x80 | (code & 0x3f)) << SHIFT[i++ & 3];
          }
        }
      }

      this.lastByteIndex = i;
      this.bytes += i - this.start;
      if (i >= 64) {
        this.block = blocks[16];
        this.start = i - 64;
        this.hash();
        this.hashed = true;
      } else {
        this.start = i;
      }
    }
    if (this.bytes > 4294967295) {
      this.hBytes += this.bytes / 4294967296 << 0;
      this.bytes = this.bytes % 4294967296;
    }
    return this;
  };

  Sha256.prototype.finalize = function () {
    if (this.finalized) {
      return;
    }
    this.finalized = true;
    var blocks = this.blocks, i = this.lastByteIndex;
    blocks[16] = this.block;
    blocks[i >>> 2] |= EXTRA[i & 3];
    this.block = blocks[16];
    if (i >= 56) {
      if (!this.hashed) {
        this.hash();
      }
      blocks[0] = this.block;
      blocks[16] = blocks[1] = blocks[2] = blocks[3] =
        blocks[4] = blocks[5] = blocks[6] = blocks[7] =
        blocks[8] = blocks[9] = blocks[10] = blocks[11] =
        blocks[12] = blocks[13] = blocks[14] = blocks[15] = 0;
    }
    blocks[14] = this.hBytes << 3 | this.bytes >>> 29;
    blocks[15] = this.bytes << 3;
    this.hash();
  };

  Sha256.prototype.hash = function () {
    var a = this.h0, b = this.h1, c = this.h2, d = this.h3, e = this.h4, f = this.h5, g = this.h6,
      h = this.h7, blocks = this.blocks, j, s0, s1, maj, t1, t2, ch, ab, da, cd, bc;

    for (j = 16; j < 64; ++j) {
      // rightrotate
      t1 = blocks[j - 15];
      s0 = ((t1 >>> 7) | (t1 << 25)) ^ ((t1 >>> 18) | (t1 << 14)) ^ (t1 >>> 3);
      t1 = blocks[j - 2];
      s1 = ((t1 >>> 17) | (t1 << 15)) ^ ((t1 >>> 19) | (t1 << 13)) ^ (t1 >>> 10);
      blocks[j] = blocks[j - 16] + s0 + blocks[j - 7] + s1 << 0;
    }

    bc = b & c;
    for (j = 0; j < 64; j += 4) {
      if (this.first) {
        if (this.is224) {
          ab = 300032;
          t1 = blocks[0] - 1413257819;
          h = t1 - 150054599 << 0;
          d = t1 + 24177077 << 0;
        } else {
          ab = 704751109;
          t1 = blocks[0] - 210244248;
          h = t1 - 1521486534 << 0;
          d = t1 + 143694565 << 0;
        }
        this.first = false;
      } else {
        s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        ab = a & b;
        maj = ab ^ (a & c) ^ bc;
        ch = (e & f) ^ (~e & g);
        t1 = h + s1 + ch + K[j] + blocks[j];
        t2 = s0 + maj;
        h = d + t1 << 0;
        d = t1 + t2 << 0;
      }
      s0 = ((d >>> 2) | (d << 30)) ^ ((d >>> 13) | (d << 19)) ^ ((d >>> 22) | (d << 10));
      s1 = ((h >>> 6) | (h << 26)) ^ ((h >>> 11) | (h << 21)) ^ ((h >>> 25) | (h << 7));
      da = d & a;
      maj = da ^ (d & b) ^ ab;
      ch = (h & e) ^ (~h & f);
      t1 = g + s1 + ch + K[j + 1] + blocks[j + 1];
      t2 = s0 + maj;
      g = c + t1 << 0;
      c = t1 + t2 << 0;
      s0 = ((c >>> 2) | (c << 30)) ^ ((c >>> 13) | (c << 19)) ^ ((c >>> 22) | (c << 10));
      s1 = ((g >>> 6) | (g << 26)) ^ ((g >>> 11) | (g << 21)) ^ ((g >>> 25) | (g << 7));
      cd = c & d;
      maj = cd ^ (c & a) ^ da;
      ch = (g & h) ^ (~g & e);
      t1 = f + s1 + ch + K[j + 2] + blocks[j + 2];
      t2 = s0 + maj;
      f = b + t1 << 0;
      b = t1 + t2 << 0;
      s0 = ((b >>> 2) | (b << 30)) ^ ((b >>> 13) | (b << 19)) ^ ((b >>> 22) | (b << 10));
      s1 = ((f >>> 6) | (f << 26)) ^ ((f >>> 11) | (f << 21)) ^ ((f >>> 25) | (f << 7));
      bc = b & c;
      maj = bc ^ (b & d) ^ cd;
      ch = (f & g) ^ (~f & h);
      t1 = e + s1 + ch + K[j + 3] + blocks[j + 3];
      t2 = s0 + maj;
      e = a + t1 << 0;
      a = t1 + t2 << 0;
      this.chromeBugWorkAround = true;
    }

    this.h0 = this.h0 + a << 0;
    this.h1 = this.h1 + b << 0;
    this.h2 = this.h2 + c << 0;
    this.h3 = this.h3 + d << 0;
    this.h4 = this.h4 + e << 0;
    this.h5 = this.h5 + f << 0;
    this.h6 = this.h6 + g << 0;
    this.h7 = this.h7 + h << 0;
  };

  Sha256.prototype.hex = function () {
    this.finalize();

    var h0 = this.h0, h1 = this.h1, h2 = this.h2, h3 = this.h3, h4 = this.h4, h5 = this.h5,
      h6 = this.h6, h7 = this.h7;

    var hex = HEX_CHARS[(h0 >>> 28) & 0x0F] + HEX_CHARS[(h0 >>> 24) & 0x0F] +
      HEX_CHARS[(h0 >>> 20) & 0x0F] + HEX_CHARS[(h0 >>> 16) & 0x0F] +
      HEX_CHARS[(h0 >>> 12) & 0x0F] + HEX_CHARS[(h0 >>> 8) & 0x0F] +
      HEX_CHARS[(h0 >>> 4) & 0x0F] + HEX_CHARS[h0 & 0x0F] +
      HEX_CHARS[(h1 >>> 28) & 0x0F] + HEX_CHARS[(h1 >>> 24) & 0x0F] +
      HEX_CHARS[(h1 >>> 20) & 0x0F] + HEX_CHARS[(h1 >>> 16) & 0x0F] +
      HEX_CHARS[(h1 >>> 12) & 0x0F] + HEX_CHARS[(h1 >>> 8) & 0x0F] +
      HEX_CHARS[(h1 >>> 4) & 0x0F] + HEX_CHARS[h1 & 0x0F] +
      HEX_CHARS[(h2 >>> 28) & 0x0F] + HEX_CHARS[(h2 >>> 24) & 0x0F] +
      HEX_CHARS[(h2 >>> 20) & 0x0F] + HEX_CHARS[(h2 >>> 16) & 0x0F] +
      HEX_CHARS[(h2 >>> 12) & 0x0F] + HEX_CHARS[(h2 >>> 8) & 0x0F] +
      HEX_CHARS[(h2 >>> 4) & 0x0F] + HEX_CHARS[h2 & 0x0F] +
      HEX_CHARS[(h3 >>> 28) & 0x0F] + HEX_CHARS[(h3 >>> 24) & 0x0F] +
      HEX_CHARS[(h3 >>> 20) & 0x0F] + HEX_CHARS[(h3 >>> 16) & 0x0F] +
      HEX_CHARS[(h3 >>> 12) & 0x0F] + HEX_CHARS[(h3 >>> 8) & 0x0F] +
      HEX_CHARS[(h3 >>> 4) & 0x0F] + HEX_CHARS[h3 & 0x0F] +
      HEX_CHARS[(h4 >>> 28) & 0x0F] + HEX_CHARS[(h4 >>> 24) & 0x0F] +
      HEX_CHARS[(h4 >>> 20) & 0x0F] + HEX_CHARS[(h4 >>> 16) & 0x0F] +
      HEX_CHARS[(h4 >>> 12) & 0x0F] + HEX_CHARS[(h4 >>> 8) & 0x0F] +
      HEX_CHARS[(h4 >>> 4) & 0x0F] + HEX_CHARS[h4 & 0x0F] +
      HEX_CHARS[(h5 >>> 28) & 0x0F] + HEX_CHARS[(h5 >>> 24) & 0x0F] +
      HEX_CHARS[(h5 >>> 20) & 0x0F] + HEX_CHARS[(h5 >>> 16) & 0x0F] +
      HEX_CHARS[(h5 >>> 12) & 0x0F] + HEX_CHARS[(h5 >>> 8) & 0x0F] +
      HEX_CHARS[(h5 >>> 4) & 0x0F] + HEX_CHARS[h5 & 0x0F] +
      HEX_CHARS[(h6 >>> 28) & 0x0F] + HEX_CHARS[(h6 >>> 24) & 0x0F] +
      HEX_CHARS[(h6 >>> 20) & 0x0F] + HEX_CHARS[(h6 >>> 16) & 0x0F] +
      HEX_CHARS[(h6 >>> 12) & 0x0F] + HEX_CHARS[(h6 >>> 8) & 0x0F] +
      HEX_CHARS[(h6 >>> 4) & 0x0F] + HEX_CHARS[h6 & 0x0F];
    if (!this.is224) {
      hex += HEX_CHARS[(h7 >>> 28) & 0x0F] + HEX_CHARS[(h7 >>> 24) & 0x0F] +
        HEX_CHARS[(h7 >>> 20) & 0x0F] + HEX_CHARS[(h7 >>> 16) & 0x0F] +
        HEX_CHARS[(h7 >>> 12) & 0x0F] + HEX_CHARS[(h7 >>> 8) & 0x0F] +
        HEX_CHARS[(h7 >>> 4) & 0x0F] + HEX_CHARS[h7 & 0x0F];
    }
    return hex;
  };

  Sha256.prototype.toString = Sha256.prototype.hex;

  Sha256.prototype.digest = function () {
    this.finalize();

    var h0 = this.h0, h1 = this.h1, h2 = this.h2, h3 = this.h3, h4 = this.h4, h5 = this.h5,
      h6 = this.h6, h7 = this.h7;

    var arr = [
      (h0 >>> 24) & 0xFF, (h0 >>> 16) & 0xFF, (h0 >>> 8) & 0xFF, h0 & 0xFF,
      (h1 >>> 24) & 0xFF, (h1 >>> 16) & 0xFF, (h1 >>> 8) & 0xFF, h1 & 0xFF,
      (h2 >>> 24) & 0xFF, (h2 >>> 16) & 0xFF, (h2 >>> 8) & 0xFF, h2 & 0xFF,
      (h3 >>> 24) & 0xFF, (h3 >>> 16) & 0xFF, (h3 >>> 8) & 0xFF, h3 & 0xFF,
      (h4 >>> 24) & 0xFF, (h4 >>> 16) & 0xFF, (h4 >>> 8) & 0xFF, h4 & 0xFF,
      (h5 >>> 24) & 0xFF, (h5 >>> 16) & 0xFF, (h5 >>> 8) & 0xFF, h5 & 0xFF,
      (h6 >>> 24) & 0xFF, (h6 >>> 16) & 0xFF, (h6 >>> 8) & 0xFF, h6 & 0xFF
    ];
    if (!this.is224) {
      arr.push((h7 >>> 24) & 0xFF, (h7 >>> 16) & 0xFF, (h7 >>> 8) & 0xFF, h7 & 0xFF);
    }
    return arr;
  };

  Sha256.prototype.array = Sha256.prototype.digest;

  Sha256.prototype.arrayBuffer = function () {
    this.finalize();

    var buffer = new ArrayBuffer(this.is224 ? 28 : 32);
    var dataView = new DataView(buffer);
    dataView.setUint32(0, this.h0);
    dataView.setUint32(4, this.h1);
    dataView.setUint32(8, this.h2);
    dataView.setUint32(12, this.h3);
    dataView.setUint32(16, this.h4);
    dataView.setUint32(20, this.h5);
    dataView.setUint32(24, this.h6);
    if (!this.is224) {
      dataView.setUint32(28, this.h7);
    }
    return buffer;
  };

  function HmacSha256(key, is224, sharedMemory) {
    var i, type = typeof key;
    if (type === 'string') {
      var bytes = [], length = key.length, index = 0, code;
      for (i = 0; i < length; ++i) {
        code = key.charCodeAt(i);
        if (code < 0x80) {
          bytes[index++] = code;
        } else if (code < 0x800) {
          bytes[index++] = (0xc0 | (code >>> 6));
          bytes[index++] = (0x80 | (code & 0x3f));
        } else if (code < 0xd800 || code >= 0xe000) {
          bytes[index++] = (0xe0 | (code >>> 12));
          bytes[index++] = (0x80 | ((code >>> 6) & 0x3f));
          bytes[index++] = (0x80 | (code & 0x3f));
        } else {
          code = 0x10000 + (((code & 0x3ff) << 10) | (key.charCodeAt(++i) & 0x3ff));
          bytes[index++] = (0xf0 | (code >>> 18));
          bytes[index++] = (0x80 | ((code >>> 12) & 0x3f));
          bytes[index++] = (0x80 | ((code >>> 6) & 0x3f));
          bytes[index++] = (0x80 | (code & 0x3f));
        }
      }
      key = bytes;
    } else {
      if (type === 'object') {
        if (key === null) {
          throw new Error(ERROR);
        } else if (ARRAY_BUFFER && key.constructor === ArrayBuffer) {
          key = new Uint8Array(key);
        } else if (!Array.isArray(key)) {
          if (!ARRAY_BUFFER || !ArrayBuffer.isView(key)) {
            throw new Error(ERROR);
          }
        }
      } else {
        throw new Error(ERROR);
      }
    }

    if (key.length > 64) {
      key = (new Sha256(is224, true)).update(key).array();
    }

    var oKeyPad = [], iKeyPad = [];
    for (i = 0; i < 64; ++i) {
      var b = key[i] || 0;
      oKeyPad[i] = 0x5c ^ b;
      iKeyPad[i] = 0x36 ^ b;
    }

    Sha256.call(this, is224, sharedMemory);

    this.update(iKeyPad);
    this.oKeyPad = oKeyPad;
    this.inner = true;
    this.sharedMemory = sharedMemory;
  }
  HmacSha256.prototype = new Sha256();

  HmacSha256.prototype.finalize = function () {
    Sha256.prototype.finalize.call(this);
    if (this.inner) {
      this.inner = false;
      var innerHash = this.array();
      Sha256.call(this, this.is224, this.sharedMemory);
      this.update(this.oKeyPad);
      this.update(innerHash);
      Sha256.prototype.finalize.call(this);
    }
  };

  var exports = createMethod();
  exports.sha256 = exports;
  exports.sha224 = createMethod(true);
  exports.sha256.hmac = createHmacMethod();
  exports.sha224.hmac = createHmacMethod(true);

  if (COMMON_JS) {
    module.exports = exports;
  } else {
    root.sha256 = exports.sha256;
    root.sha224 = exports.sha224;
    if (AMD) {
      define(function () {
        return exports;
      });
    }
  }
})();

return module.exports.sha256;})();
const createHash=algorithm=>{if(algorithm!=='sha256')throw Error('HASH_ALGORITHM');const h=sha256.create();return {update(v){if(typeof v!=='string'||!v.isWellFormed())throw Error('HASH_INPUT');h.update(v);return this;},digest(format){if(format!=='hex')throw Error('HASH_FORMAT');return h.hex();}};};
const {normalizeMaterialLookup,buildMaterialIndex}=(()=>{
const fail = message => { throw new Error(message); };
const text = (v,max=500) => {
 if(typeof v!=='string'||!v.trim()||v.length>max) fail('INVALID_TEXT');
 return v.trim().normalize('NFC');
};
const materialId = v => {
 if(typeof v!=='string'||!/^MAT-[0-9]{4}-[0-9]{4,12}$/.test(v)) fail('INVALID_MATERIAL_ID');
 return v;
};
const normalizeMaterialLookup = v => text(v).toLowerCase().replace(/\s+/gu,' ');
function buildMaterialIndex(rows){
 if(!Array.isArray(rows)) fail('INVALID_IDENTITIES');
 const index=new Map();
 for(const row of rows){
  const id=materialId(row.id),unit=text(row.unit,30);
  if(index.has(id)) fail('DUPLICATE_MATERIAL_ID');
  const target=row.redirectTo==null?null:materialId(row.redirectTo);
  index.set(id,Object.freeze({id,unit,name:text(row.name),redirectTo:target}));
 }
 for(const item of index.values()){
  if(item.redirectTo===null) continue;
  const target=index.get(item.redirectTo);
  // One-hop redirects only: no chains, cycles, self links or incompatible units.
  if(!target||target.redirectTo!==null||target.id===item.id||target.unit!==item.unit) fail('INVALID_REDIRECT');
 }
 return index;
}

return {normalizeMaterialLookup,buildMaterialIndex};})();
const fail=code=>{throw Error('MAT01_IMPORT_'+code);};
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const hash=v=>createHash('sha256').update(v).digest('hex');
const stable=v=>Array.isArray(v)?'['+v.map(stable).join(',')+']':v!==null&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
const digest=v=>hash(stable(v));
const blob='aaf74d00f5beff8861aeef668aab96d494b3b5a2';
const schema={
 EstimatorMaterials:['materialId','createdAt','updatedAt','status','materialKey','materialName','category','unit','notes','clientRequestId'],
 EstimatorMaterialAliases:['aliasId','materialId','createdAt','updatedAt','status','aliasKey','aliasName','unit','sourceType','sourceRef','notes','clientRequestId'],
 EstimatorMaterialSpecs:['materialSpecId','materialId','createdAt','updatedAt','status','systemCode','classCode','subtypeCode','diameter','materialTypeCode','structureKey','sourceType','notes','clientRequestId','angleDeg'],
 EstimatorCardMaterialRefs:['cardMaterialRefId','createdAt','updatedAt','status','refKey','cardKey','materialLineId','sourceMaterialKey','materialId','sourceType','sourceRef','clientRequestId']
};
const emptyTables=['EstimatorSuppliers','EstimatorMaterialVariants','EstimatorMaterialPriceFacts','EstimatorCardMaterials','EstimatorBrands'];
const absentTable='EstimatorMaterialPriceHistory';
const ids=['materialId','aliasId','materialSpecId','cardMaterialRefId'];
const keys=Object.keys(schema);
const need=(v,max=500)=>{if(typeof v!=='string'||!v.trim()||v.length>max)fail('TEXT');return v;};
const legacyKey=(n,u)=>[n,u].map(x=>x.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()).join('|');
const time=v=>{if(typeof v!=='string'||!Number.isFinite(Date.parse(v))||new Date(v).toISOString()!==v)fail('TIMESTAMP');return v;};

function sourceRecipeRows(){return [{"cardKey":"WC","name":"Угольник Ø20 ВР","quantity":"1","unit":"шт","section":"Вода"},{"cardKey":"WC","name":"Тройник Ø20-20-20","quantity":"1","unit":"шт","section":"Вода"},{"cardKey":"WC","name":"Вентиль Ø20","quantity":"1","unit":"шт","section":"Вода"},{"cardKey":"WC","name":"Шланг 45 см","quantity":"1","unit":"шт","section":"Вода"},{"cardKey":"WC","name":"Труба Ø20","quantity":"0.5","unit":"м","section":"Вода"},{"cardKey":"WC","name":"Заглушка Ø20 НР","quantity":"1","unit":"шт","section":"Вода"},{"cardKey":"WC","name":"Гофра Ø110","quantity":"1","unit":"шт","section":"Канализация"},{"cardKey":"WC","name":"Тройник Ø110-110-110 45°","quantity":"1","unit":"шт","section":"Канализация"},{"cardKey":"WC","name":"Переход Ø110-50","quantity":"1","unit":"шт","section":"Канализация"},{"cardKey":"WASH","name":"Z-панель","quantity":"1","unit":"шт","section":"Вода Ø20"},{"cardKey":"WASH","name":"Труба Ø20","quantity":"0.5","unit":"м","section":"Вода Ø20"},{"cardKey":"WASH","name":"Заглушка Ø20 НР","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"WASH","name":"Вентиль Ø20","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"WASH","name":"Утка Ø20","quantity":"1","unit":"шт","section":"Вода Ø20"},{"cardKey":"WASH","name":"Тройник Ø20-20-20","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"WASH","name":"Угольник Ø50 90°","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"WASH","name":"Угольник Ø50 45°","quantity":"3","unit":"шт","section":"Канализация Ø50"},{"cardKey":"WASH","name":"Тройник Ø50 45°","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"WASH","name":"Заглушка Ø50","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"SH","name":"Z-панель","quantity":"1","unit":"шт","section":"Вода Ø20"},{"cardKey":"SH","name":"Утка Ø20","quantity":"1","unit":"шт","section":"Вода Ø20"},{"cardKey":"SH","name":"Тройник Ø20-20-20","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"SH","name":"Труба Ø20","quantity":"0.7","unit":"м","section":"Вода Ø20"},{"cardKey":"SH","name":"Заглушка Ø20 НР","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"SH","name":"Тройник Ø50 45°","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"SH","name":"Угольник Ø50 45°","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"SH","name":"Угольник для трапа (короткий)","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"SH+","name":"Z-панель","quantity":"1","unit":"шт","section":"Вода Ø20"},{"cardKey":"SH+","name":"Утка Ø20","quantity":"1","unit":"шт","section":"Вода Ø20"},{"cardKey":"SH+","name":"Тройник Ø20-20-20","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"SH+","name":"Труба Ø20","quantity":"0.7","unit":"м","section":"Вода Ø20"},{"cardKey":"SH+","name":"Заглушка Ø20 НР","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"SH+","name":"Тройник Ø50 45°","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"SH+","name":"Угольник Ø50 45°","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"SH+","name":"Угольник для трапа (короткий)","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"BATH","name":"Z-панель","quantity":"1","unit":"шт","section":"Вода Ø20"},{"cardKey":"BATH","name":"Утка Ø20","quantity":"1","unit":"шт","section":"Вода Ø20"},{"cardKey":"BATH","name":"Тройник Ø20-20-20","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"BATH","name":"Труба Ø20","quantity":"0.7","unit":"м","section":"Вода Ø20"},{"cardKey":"BATH","name":"Заглушка Ø20 НР","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"BATH","name":"Тройник Ø50 45°","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"BATH","name":"Угольник Ø50 45°","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"BATH","name":"Сифон для ванны","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"JAC","name":"Z-панель","quantity":"1","unit":"шт","section":"Вода Ø20"},{"cardKey":"JAC","name":"Утка Ø20","quantity":"1","unit":"шт","section":"Вода Ø20"},{"cardKey":"JAC","name":"Тройник Ø20-20-20","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"JAC","name":"Труба Ø20","quantity":"0.7","unit":"м","section":"Вода Ø20"},{"cardKey":"JAC","name":"Заглушка Ø20 НР","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"JAC","name":"Тройник Ø50 45°","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"JAC","name":"Угольник Ø50 45°","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"JAC","name":"Сифон для джакузи","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"KIT","name":"Z-панель","quantity":"1","unit":"шт","section":"Вода Ø20"},{"cardKey":"KIT","name":"Тройник Ø20-20-20","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"KIT","name":"Угольник Ø20 90°","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"KIT","name":"Заглушка Ø20 НР","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"KIT","name":"Вентиль Ø20","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"KIT","name":"Угольник Ø50 90°","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"KIT","name":"Угольник Ø50 45°","quantity":"2","unit":"шт","section":"Канализация Ø50"},{"cardKey":"WM","name":"Угольник Ø20 ВР","quantity":"1","unit":"шт","section":"Вода"},{"cardKey":"WM","name":"Тройник Ø20-20-20","quantity":"1","unit":"шт","section":"Вода"},{"cardKey":"WM","name":"Заглушка Ø20 НР","quantity":"1","unit":"шт","section":"Вода"},{"cardKey":"WM","name":"Утка Ø20","quantity":"1","unit":"шт","section":"Вода"},{"cardKey":"WM","name":"Вентиль Ø25","quantity":"1","unit":"шт","section":"Вода"},{"cardKey":"WM","name":"Угольник Ø50 90°","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"WM","name":"Заглушка Ø50","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"WM","name":"Тройник Ø50 45°","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"WM","name":"Тандзик","quantity":"1","unit":"шт","section":"Канализация Ø50"},{"cardKey":"WMETER","name":"Переход Ø20 ВР","quantity":"3","unit":"шт","section":"Вода Ø20"},{"cardKey":"WMETER","name":"Угольник Ø20 90°","quantity":"4","unit":"шт","section":"Вода Ø20"},{"cardKey":"WMETER","name":"Вентиль Ø20 ВР","quantity":"1","unit":"шт","section":"Вода Ø20"},{"cardKey":"WMETER","name":"Фильтр Ø20","quantity":"1","unit":"шт","section":"Вода Ø20"},{"cardKey":"WMETER","name":"Обратный клапан Ø20","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"WMETER","name":"Труба Ø20","quantity":"1","unit":"м","section":"Вода Ø20"},{"cardKey":"I-HG","name":"Угольник Ø20 НР","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"I-HG","name":"Утка Ø20","quantity":"1","unit":"шт","section":"Вода Ø20"},{"cardKey":"I-HG","name":"Тройник Ø20-20-20","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"I-HG","name":"Труба Ø20","quantity":"0.5","unit":"м","section":"Вода Ø20"},{"cardKey":"INSTALL","name":"Американка Ø20","quantity":"1","unit":"шт","section":"Вода Ø20"},{"cardKey":"INSTALL","name":"Угольник Ø20 90°","quantity":"2","unit":"шт","section":"Вода Ø20"},{"cardKey":"INSTALL","name":"Тройник Ø20-20-20","quantity":"1","unit":"шт","section":"Вода Ø20"},{"cardKey":"INSTALL","name":"Труба Ø20","quantity":"1","unit":"м","section":"Вода Ø20"},{"cardKey":"INSTALL","name":"Угольник Ø110 45°","quantity":"1","unit":"шт","section":"Канализация Ø110"},{"cardKey":"INSTALL","name":"Заглушка Ø50","quantity":"1","unit":"шт","section":"Канализация Ø110"},{"cardKey":"INSTALL","name":"Тройник Ø110 45°","quantity":"1","unit":"шт","section":"Канализация Ø110"}];}
function snapshotManifest(tables){
 if(!tables||typeof tables!=='object'||Array.isArray(tables)||Object.keys(tables).sort().join('|')!==keys.concat(emptyTables,absentTable).sort().join('|'))fail('TABLE_COVERAGE');
 const out={};
 for(let i=0;i<keys.length;i++){
  const k=keys[i],rows=tables[k],id=ids[i];
  if(!Array.isArray(rows)||rows.length>5000)fail('TABLE_ROWS');
  const seen=new Set();
  for(const row of rows){
   if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).sort().join('|')!==schema[k].slice().sort().join('|'))fail('FIELD_COVERAGE');
   // Export adapter must supply lossless scalar values: string or explicit null.
   if(Object.values(row).some(v=>v!==null&&typeof v!=='string'))fail('FIELD_TYPE');
   need(row[id],120);if(seen.has(row[id]))fail('DUPLICATE_ID');seen.add(row[id]);
   time(row.createdAt);time(row.updatedAt);
  }
  out[k]={count:rows.length,sha256:digest(rows.slice().sort((a,b)=>a[id]<b[id]?-1:a[id]>b[id]?1:0))};
 }
 for(const k of emptyTables){if(!Array.isArray(tables[k])||tables[k].length!==0)fail('NONEMPTY_UNSUPPORTED_TABLE');out[k]={count:0,sha256:digest([])};}
 // Null means proven absent in provider metadata, [] means present and empty.
 // Do not silently treat absence as a successful empty-table query.
 if(tables[absentTable]!==null&&(!Array.isArray(tables[absentTable])||tables[absentTable].length))fail('NONEMPTY_UNSUPPORTED_TABLE');
 out[absentTable]=tables[absentTable]===null?{presence:'ABSENT',count:null,sha256:null}:{presence:'PRESENT',count:0,sha256:digest([])};
 return out;
}
// Private comparison: no values are returned in mismatch reports. Null and
// empty string remain different; adapters must not silently normalize source values.
function compareMaterialSnapshots(left,right){
 const a=snapshotManifest(left.tables),b=snapshotManifest(right.tables),differences=[];
 let comparedFields=0;
 for(let i=0;i<keys.length;i++){
  const name=keys[i],id=ids[i],lm=new Map(left.tables[name].map(x=>[x[id],x])),rm=new Map(right.tables[name].map(x=>[x[id],x]));
  for(const key of new Set([...lm.keys(),...rm.keys()])){
   const x=lm.get(key),y=rm.get(key);
   if(!x||!y){differences.push({table:name,id:key,field:'__ROW__'});continue;}
   for(const field of schema[name]){comparedFields++;if(x[field]!==y[field])differences.push({table:name,id:key,field});}
  }
 }
 for(const year of new Set([...Object.keys(left.counters||{}),...Object.keys(right.counters||{})]))if(left.counters?.[year]!==right.counters?.[year])differences.push({table:'COUNTERS',id:year,field:'lastValue'});
 if(a[absentTable].presence!==b[absentTable].presence)differences.push({table:absentTable,id:null,field:'__PRESENCE__'});
 const receiptSha256=digest({left:materialSnapshotDigest(left),right:materialSnapshotDigest(right),differences});
 return {equal:differences.length===0,comparedFields,differences,receiptSha256,leftManifest:a,rightManifest:b};
}
function ownerEnrichment(approval,index,specs){
 const input=approval.enrichment??[];
 if(!Array.isArray(input)||input.length>29)fail('ENRICHMENT_REVIEW');
 if(input.length&&approval.enrichmentSha256!==digest(input))fail('ENRICHMENT_DIGEST');
 const map=new Map(),attrTypes=new Map(),aliases=[];
 for(const x of input){
  if(!x||!index.has(x.materialId)||map.has(x.materialId)||!sha(x.evidenceSha256))fail('ENRICHMENT_REVIEW');
  const classification=x.classification??{};
  if(typeof classification!=='object'||Array.isArray(classification)||Object.keys(classification).some(k=>!['systemCode','categoryCode','productType','manufacturingMaterial'].includes(k)))fail('ENRICHMENT_CLASSIFICATION');
  // Only confirmed owner decisions are allowed in identity projection.
  const confirmed={};for(const [k,v] of Object.entries(classification)){if(v.confidence!=='confirmed'||!sha(v.evidenceSha256))fail('UNCONFIRMED_CLASSIFICATION');confirmed[k]=need(v.value,120);}
  const spec=specs.find(s=>s.materialId===x.materialId),attrs=[],seen=new Set();
  for(const a of x.attributes??[]){
   if(!a||!/^[A-Z][A-Z0-9_]{0,79}$/.test(a.key)||!['number','text','boolean'].includes(a.type)||typeof a.unit!=='string'||a.unit.length>30||!['confirmed','proposed','unknown'].includes(a.confidence))fail('ENRICHMENT_ATTRIBUTE');
   const ordinal=a.ordinal??1;if(!Number.isInteger(ordinal)||ordinal<1||ordinal>100||seen.has(a.key+'|'+ordinal))fail('ENRICHMENT_ATTRIBUTE');seen.add(a.key+'|'+ordinal);
   const t=a.type+'|'+a.unit;if(attrTypes.has(a.key)&&attrTypes.get(a.key)!==t)fail('ENRICHMENT_ATTRIBUTE_CONTRACT');attrTypes.set(a.key,t);
   if(a.confidence==='unknown'){if(a.value!==null)fail('ENRICHMENT_UNKNOWN_VALUE');}
   else{
    if(!sha(a.evidenceSha256))fail('ENRICHMENT_ATTRIBUTE_EVIDENCE');
    if(a.type==='number'&&(typeof a.value!=='string'||!/^[-]?\d{1,18}(?:\.\d{1,12})?$/.test(a.value)))fail('ENRICHMENT_NUMBER');
    if(a.type==='text')need(a.value,500);
    if(a.type==='boolean'&&typeof a.value!=='boolean')fail('ENRICHMENT_BOOLEAN');
   }
   attrs.push({specId:spec.materialSpecId,key:a.key,type:a.type,unit:a.unit,ordinal,confidence:a.confidence,value:a.value,evidence:a.confidence==='unknown'?null:a.evidenceSha256});
  }
  if(attrs.length>100)fail('ENRICHMENT_ATTRIBUTE_LIMIT');
  const aliasList=x.aliases??[];if(!Array.isArray(aliasList)||aliasList.length>20)fail('ENRICHMENT_ALIAS_LIMIT');
  for(const a of aliasList){
   const name=need(a.name);if(!['ru','hy','en'].includes(a.languageCode)||!sha(a.evidenceSha256))fail('ENRICHMENT_ALIAS');
   const aliasId='MAL-IMPORT-'+digest([x.materialId,name,a.languageCode]).slice(0,40);
   if(aliases.some(y=>y.aliasId===aliasId))fail('ENRICHMENT_ALIAS_DUPLICATE');
   aliases.push({aliasId,materialId:x.materialId,name,languageCode:a.languageCode,evidence:a.evidenceSha256});
  }
  map.set(x.materialId,{confirmed,attrs});
 }
 return {map,aliases,digest:digest(input)};
}
function materialEnrichmentDigest(input){return digest(input);}
function prepareMaterialSnapshot(snapshot,approval){
 if(!snapshot||!approval||!sha(approval.snapshotSha256)||!sha(approval.reconciliationReceiptSha256))fail('REVIEW_REQUIRED');
 const manifest=snapshotManifest(snapshot.tables);
 const checksum=digest({sourceSystem:snapshot.sourceSystem,asOf:snapshot.asOf,manifest,counters:snapshot.counters});
 if(checksum!==approval.snapshotSha256)fail('SNAPSHOT_DRIFT');
 time(snapshot.asOf);
 if(!['SYNTHETIC','LEGACY_GOOGLE','LEGACY_SUPABASE'].includes(snapshot.sourceSystem))fail('SOURCE');
 const t=snapshot.tables,materials=t.EstimatorMaterials,aliases=t.EstimatorMaterialAliases,specs=t.EstimatorMaterialSpecs,refs=t.EstimatorCardMaterialRefs;
 if(materials.length!==29||aliases.length!==29||specs.length!==29||refs.length!==84)fail('CHECKPOINT_COUNT_DRIFT');
 const redirect=approval.redirect;
 if(!redirect||!sha(redirect.evidenceSha256)||redirect.from===redirect.to)fail('REDIRECT_REVIEW');
 if(snapshot.sourceSystem!=='SYNTHETIC'&&(redirect.from!=='MAT-2026-0029'||redirect.to!=='MAT-2026-0008'))fail('REDIRECT_POLICY');
 if(snapshot.sourceSystem!=='SYNTHETIC'){
  if(snapshot.tables[absentTable]!==null)fail('SOURCE_SCHEMA_DRIFT');
  const expected=Array.from({length:29},(_,i)=>'MAT-2026-'+String(i+1).padStart(4,'0')).sort();
  if(materials.map(m=>m.materialId).sort().join('|')!==expected.join('|'))fail('HISTORICAL_ID_DRIFT');
 }
 const rawIndex=new Map(materials.map(m=>[m.materialId,m]));
 if(!rawIndex.has(redirect.from)||!rawIndex.has(redirect.to))fail('REDIRECT_REVIEW');
 const index=buildMaterialIndex(materials.map(m=>{
  if(m.status!=='active'||m.materialKey!==legacyKey(need(m.materialName),need(m.unit,30)))fail('MATERIAL_SOURCE_DRIFT');
  return {id:m.materialId,name:m.materialName,unit:m.unit,redirectTo:m.materialId===redirect.from?redirect.to:null};
 }));
 if([...index.values()].filter(x=>!x.redirectTo).length!==28)fail('CANONICAL_COUNT');
 for(const rows of [aliases,specs]){
  const parents=new Set();
  for(const row of rows){
   const m=rawIndex.get(row.materialId);if(!m||parents.has(row.materialId)||row.status!=='active')fail('PARENT_COVERAGE');parents.add(row.materialId);
   if(rows===aliases&&(row.unit!==m.unit||row.aliasKey!==legacyKey(need(row.aliasName),row.unit)))fail('ALIAS_DRIFT');
  }
  if(parents.size!==29)fail('PARENT_COVERAGE');
 }
 const recipes=sourceRecipeRows(),used=new Set(),sourceRefs=refs.map(ref=>{
  const m=rawIndex.get(ref.materialId);
  if(!m||ref.status!=='active'||ref.sourceType!=='SYSTEM_SOURCE'||ref.sourceMaterialKey!==m.materialKey||!ref.cardKey.startsWith('SYS:'))fail('REF_SOURCE_DRIFT');
  const card=ref.cardKey.slice(4);
  const expectedRefKey=ref.materialLineId?'LINE|'+ref.materialLineId:'SOURCE|'+ref.cardKey+'|'+ref.sourceMaterialKey;
  if(ref.refKey!==expectedRefKey)fail('REF_KEY_DRIFT');
  const match=recipes.map((row,i)=>({row,i})).filter(({row})=>row.cardKey===card&&row.name===m.materialName&&row.unit===m.unit);
  if(match.length!==1||used.has(match[0].i))fail('RECIPE_LINK_DRIFT');
  used.add(match[0].i);
  return {raw:ref,recipe:match[0].row,sourceLineId:ref.materialLineId||ref.refKey};
 });
 if(used.size!==84)fail('RECIPE_LINK_COVERAGE');
 if(!snapshot.counters||typeof snapshot.counters!=='object'||Array.isArray(snapshot.counters))fail('COUNTER_COVERAGE');
 const maxima={};for(const m of materials){const [,year,n]=m.materialId.split('-');maxima[year]=Math.max(maxima[year]||0,Number(n));}
 const counters=Object.entries(snapshot.counters).map(([year,value])=>{
  if(!/^[2-9]\d{3}$/.test(year)||Number(year)<2020||typeof value!=='string'||!/^\d{1,12}$/.test(value)||Number(value)<(maxima[year]||0))fail('COUNTER_DRIFT');
  return [Number(year),value];
 });
 if(Object.keys(maxima).some(y=>!Object.hasOwn(snapshot.counters,y)))fail('COUNTER_COVERAGE');
 const enrichment=ownerEnrichment(approval,index,specs);
 const authorityDigest=digest({checksum,redirect,receipt:approval.reconciliationReceiptSha256,enrichment:enrichment.digest});
 return {manifest,checksum,authorityDigest,index,materials,aliases,specs,sourceRefs,counters,redirect,enrichment,sourceSystem:snapshot.sourceSystem,asOf:snapshot.asOf};
}
function materialSnapshotDigest(snapshot){
 return digest({sourceSystem:snapshot.sourceSystem,asOf:snapshot.asOf,manifest:snapshotManifest(snapshot.tables),counters:snapshot.counters});
}

function materialSeedOperations(p){
 const ops=[],emit=(sql,params)=>ops.push({sql,params});
  const sorted=p.materials.slice().sort((a,b)=>Number(a.materialId===p.redirect.from)-Number(b.materialId===p.redirect.from));
  for(const m of sorted){
   const x=p.enrichment.map.get(m.materialId)?.confirmed??{};
   emit('INSERT INTO public.mvp_material_identities(material_id,name,base_unit,category_code,system_code,product_type,manufacturing_material,status,redirect_to,origin,legacy_record,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',[m.materialId,m.materialName,m.unit,x.categoryCode??m.category,x.systemCode??null,x.productType??null,x.manufacturingMaterial??null,m.materialId===p.redirect.from?'redirect':'active',m.materialId===p.redirect.from?p.redirect.to:null,p.sourceSystem,JSON.stringify(m),m.createdAt,m.updatedAt]);
  }
  for(const a of p.aliases)emit('INSERT INTO public.mvp_material_aliases(alias_id,material_id,original_name,lookup_key,origin,evidence_ref,status,legacy_record) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[a.aliasId,a.materialId,a.aliasName,normalizeMaterialLookup(a.aliasName),p.sourceSystem,a.sourceRef||null,a.status,JSON.stringify(a)]);
  for(const s of p.specs)emit('INSERT INTO public.mvp_material_specs(spec_id,material_id,revision,origin,legacy_record) VALUES($1,$2,1,$3,$4)',[s.materialSpecId,s.materialId,p.sourceSystem,JSON.stringify(s)]);
  for(const x of p.enrichment.map.values())for(const a of x.attrs){
   emit('INSERT INTO public.mvp_material_attribute_types VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[a.key,a.type,a.unit]);
   emit('INSERT INTO public.mvp_material_attributes(spec_id,attribute_key,value_type,unit,ordinal,confidence,number_value,text_value,boolean_value,evidence_ref) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[a.specId,a.key,a.type,a.unit,a.ordinal,a.confidence,a.type==='number'?a.value:null,a.type==='text'?a.value:null,a.type==='boolean'?a.value:null,a.evidence]);
  }
  for(const a of p.enrichment.aliases)emit("INSERT INTO public.mvp_material_aliases(alias_id,material_id,original_name,lookup_key,language_code,origin,evidence_ref) VALUES($1,$2,$3,$4,$5,'OWNER_IMPORT',$6)",[a.aliasId,a.materialId,a.name,normalizeMaterialLookup(a.name),a.languageCode,a.evidence]);
  for(const f of p.sourceRefs){const r=f.raw,x=f.recipe;emit('INSERT INTO public.mvp_material_source_refs(ref_id,material_id,base_unit,original_card_key,card_key,source_line_id,original_name,section,quantity,recipe_blob,legacy_record) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[r.cardMaterialRefId,r.materialId,x.unit,r.cardKey,x.cardKey,f.sourceLineId,x.name,x.section,x.quantity,blob,JSON.stringify(r)]);}
  for(const [y,n] of p.counters)emit('INSERT INTO public.mvp_material_sequences(year,last_value) VALUES($1,$2)',[y,n]);
 return ops;
}

const {privatePacketDigest,materialLaneQuery,materialStructuralQuery,protectedInventoryQuery,protectedRowQuery,protectedObservationDigest}=(()=>{
const fail=code=>{throw Error('MAT01_PRIVATE_'+code);};
const need=(v,code)=>{if(!v)fail(code);};
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const stable=v=>Array.isArray(v)?'['+v.map(stable).join(',')+']':v!==null&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
const hash=v=>createHash('sha256').update(v).digest('hex');
export const privatePacketDigest=packet=>hash(stable(packet));
const exactKeys=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===keys.slice().sort().join('|');
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const iso=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;

const quoted=v=>'"'+v.replace(/"/g,'""')+'"';
const relation=r=>quoted(r.s)+'.'+quoted(r.t);
const predicate="n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_%'";
const lane="(n.nspname='public' AND starts_with(c.relname,'mvp_material_'))";
function materialLaneQuery(){return "SELECT (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE "+lane+")+(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND starts_with(p.proname,'mvp_material_')) AS n";}
async function materialLaneCount(c){return Number((await c.query(materialLaneQuery())).rows[0].n);}
function materialStructuralQuery(material){
 const filter=predicate+' AND '+(material?lane:'NOT '+lane);
 const fnFilter=predicate+" AND "+(material?"(n.nspname='public' AND starts_with(p.proname,'mvp_material_'))":"NOT (n.nspname='public' AND starts_with(p.proname,'mvp_material_'))");
 return "WITH rel AS (SELECT c.oid,n.nspname s,c.relname t,c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.relacl::text acl,pg_get_userbyid(c.relowner) owner_name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE "+filter+" AND c.relkind IN ('r','p','v','m','S','f')), defs AS (SELECT 'R|'||s||'.'||t||'|'||relkind::text||'|'||relrowsecurity||'|'||relforcerowsecurity||'|'||coalesce(acl,'')||'|'||owner_name AS def FROM rel UNION ALL SELECT 'C|'||r.s||'.'||r.t||'|'||a.attnum||'|'||a.attname||'|'||format_type(a.atttypid,a.atttypmod)||'|'||a.attnotnull||'|'||a.attgenerated::text||'|'||a.attidentity::text||'|'||coalesce(a.attacl::text,'')||'|'||coalesce(pg_get_expr(d.adbin,d.adrelid),'') FROM rel r JOIN pg_attribute a ON a.attrelid=r.oid AND a.attnum>0 AND NOT a.attisdropped LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum UNION ALL SELECT 'K|'||r.s||'.'||r.t||'|'||k.conname||'|'||pg_get_constraintdef(k.oid)||'|'||k.convalidated FROM rel r JOIN pg_constraint k ON k.conrelid=r.oid UNION ALL SELECT 'I|'||r.s||'.'||r.t||'|'||pg_get_indexdef(i.indexrelid) FROM rel r JOIN pg_index i ON i.indrelid=r.oid UNION ALL SELECT 'T|'||r.s||'.'||r.t||'|'||t.tgname||'|'||t.tgenabled::text||'|'||pg_get_triggerdef(t.oid) FROM rel r JOIN pg_trigger t ON t.tgrelid=r.oid WHERE NOT t.tgisinternal UNION ALL SELECT 'V|'||s||'.'||t||'|'||pg_get_viewdef(oid,true) FROM rel WHERE relkind IN ('v','m') UNION ALL SELECT 'Q|'||r.s||'.'||r.t||'|'||q.polname||'|'||q.polcmd::text||'|'||q.polpermissive||'|'||q.polroles::text||'|'||coalesce(pg_get_expr(q.polqual,q.polrelid),'')||'|'||coalesce(pg_get_expr(q.polwithcheck,q.polrelid),'') FROM rel r JOIN pg_policy q ON q.polrelid=r.oid UNION ALL SELECT 'S|'||r.s||'.'||r.t||'|'||q.seqtypid::regtype::text||'|'||q.seqstart||'|'||q.seqincrement||'|'||q.seqmax||'|'||q.seqmin||'|'||q.seqcache||'|'||q.seqcycle FROM rel r JOIN pg_sequence q ON q.seqrelid=r.oid UNION ALL SELECT 'F|'||n.nspname||'.'||p.proname||'|'||pg_get_function_identity_arguments(p.oid)||'|'||pg_get_functiondef(p.oid)||'|'||coalesce(p.proacl::text,'')||'|'||pg_get_userbyid(p.proowner) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE "+fnFilter+" AND p.prokind IN ('f','p','w')"+(material?"":" UNION ALL SELECT 'E|'||evtname||'|'||evtevent||'|'||evtenabled::text||'|'||coalesce(evttags::text,'')||'|'||evtfoid::regprocedure::text FROM pg_event_trigger UNION ALL SELECT 'N|'||nspname||'|'||pg_get_userbyid(nspowner)||'|'||coalesce(nspacl::text,'') FROM pg_namespace WHERE nspname NOT IN ('pg_catalog','information_schema') AND nspname NOT LIKE 'pg_%'")+") SELECT encode(sha256(convert_to(coalesce(string_agg(def,E'\\n' ORDER BY def),''),'UTF8')),'hex') AS digest FROM defs";
}
const protectedInventoryQuery=()=>"SELECT n.nspname AS s,c.relname AS t,c.relkind::text AS k FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE "+predicate+" AND NOT "+lane+" AND c.relkind IN ('r','p','S') ORDER BY 1,2";
function protectedRowQuery(r){
 const name=relation(r);
 return r.k==='S'?'SELECT last_value::text,is_called FROM '+name:"SELECT count(*)::text AS n,encode(sha256(convert_to(coalesce(string_agg(h,'' ORDER BY h),''),'UTF8')),'hex') AS digest FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') AS h FROM "+name+" t LIMIT 10001) q";
}
function protectedObservationDigest(rows,values,schema){
 need(rows.length<=250&&rows.length===values.length,'PROTECTED_SCOPE');
 const state=rows.map((r,i)=>{
  const x=values[i];need(x&&typeof x==='object','PROTECTED_SCOPE');
  if(r.k==='S')need(typeof x.last_value==='string'&&typeof x.is_called==='boolean','PROTECTED_SCOPE');
  else need(typeof x.n==='string'&&/^\d+$/.test(x.n)&&Number(x.n)<=10000&&sha(x.digest),'PROTECTED_SCOPE');
  return [r.s,r.t,x];
 });
 need(sha(schema),'PROTECTED_SCOPE');
 return hash(stable({schema,state}));
}

return {privatePacketDigest,materialLaneQuery,materialStructuralQuery,protectedInventoryQuery,protectedRowQuery,protectedObservationDigest};})();
const privateMigrationBody=()=>"CREATE TABLE IF NOT EXISTS public.mvp_material_authority(\n id smallint PRIMARY KEY CHECK(id=1),\n phase text NOT NULL CHECK(phase IN ('BLOCKED','LEGACY_READ_ONLY','CLEAN')),\n snapshot_sha256 text CHECK(snapshot_sha256 ~ '^[a-f0-9]{64}$'),\n fence_receipt_sha256 text CHECK(fence_receipt_sha256 ~ '^[a-f0-9]{64}$'),\n CHECK(phase<>'CLEAN' OR (snapshot_sha256 IS NOT NULL AND fence_receipt_sha256 IS NOT NULL))\n);\nINSERT INTO public.mvp_material_authority(id,phase) VALUES(1,'BLOCKED') ON CONFLICT(id) DO NOTHING;\nCREATE TABLE IF NOT EXISTS public.mvp_material_imports(\n import_key uuid PRIMARY KEY, source_system text NOT NULL, as_of timestamptz NOT NULL,\n source_sha256 text NOT NULL CHECK(source_sha256 ~ '^[a-f0-9]{64}$'),\n field_manifest jsonb NOT NULL CHECK(jsonb_typeof(field_manifest)='object'),\n created_at timestamptz NOT NULL DEFAULT now()\n);\nCREATE TABLE IF NOT EXISTS public.mvp_material_sequences(\n year integer PRIMARY KEY CHECK(year BETWEEN 2020 AND 9999),\n last_value bigint NOT NULL CHECK(last_value BETWEEN 0 AND 999999999999)\n);\nCREATE TABLE IF NOT EXISTS public.mvp_material_identities(\n material_id text PRIMARY KEY CHECK(material_id ~ '^MAT-[0-9]{4}-[0-9]{4,12}$'),\n name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 500),\n base_unit text NOT NULL CHECK(length(btrim(base_unit)) BETWEEN 1 AND 30),\n system_code text, category_code text, product_type text, manufacturing_material text,\n status text NOT NULL CHECK(status IN ('active','archived','redirect')),\n redirect_to text,\n is_canonical boolean GENERATED ALWAYS AS (redirect_to IS NULL) STORED,\n target_is_canonical boolean GENERATED ALWAYS AS (true) STORED,\n revision integer NOT NULL DEFAULT 1 CHECK(revision>0),\n origin text NOT NULL CHECK(length(btrim(origin))>0),\n legacy_record jsonb CHECK(jsonb_typeof(legacy_record)='object'),\n created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),\n CHECK((status='redirect')=(redirect_to IS NOT NULL)),\n CHECK(redirect_to IS DISTINCT FROM material_id),\n UNIQUE(material_id,base_unit), UNIQUE(material_id,base_unit,is_canonical),\n FOREIGN KEY(redirect_to,base_unit,target_is_canonical)\n REFERENCES public.mvp_material_identities(material_id,base_unit,is_canonical)\n);\nCREATE TABLE IF NOT EXISTS public.mvp_material_aliases(\n alias_id text PRIMARY KEY, material_id text NOT NULL REFERENCES public.mvp_material_identities,\n original_name text NOT NULL CHECK(length(btrim(original_name)) BETWEEN 1 AND 500),\n lookup_key text NOT NULL CHECK(length(btrim(lookup_key)) BETWEEN 1 AND 500),\n language_code text, origin text NOT NULL, evidence_ref text,\n status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),\n legacy_record jsonb CHECK(jsonb_typeof(legacy_record)='object')\n);\nCREATE INDEX IF NOT EXISTS mvp_material_alias_lookup_idx ON public.mvp_material_aliases(lookup_key);\nCREATE TABLE IF NOT EXISTS public.mvp_material_specs(\n spec_id text PRIMARY KEY, material_id text NOT NULL REFERENCES public.mvp_material_identities,\n revision integer NOT NULL CHECK(revision>0), origin text NOT NULL,\n legacy_record jsonb CHECK(jsonb_typeof(legacy_record)='object'), UNIQUE(material_id,revision)\n);\nCREATE TABLE IF NOT EXISTS public.mvp_material_attribute_types(\n attribute_key text NOT NULL, value_type text NOT NULL CHECK(value_type IN ('number','text','boolean')),\n unit text NOT NULL DEFAULT '', PRIMARY KEY(attribute_key,value_type,unit)\n);\nCREATE TABLE IF NOT EXISTS public.mvp_material_attributes(\n spec_id text NOT NULL REFERENCES public.mvp_material_specs,\n attribute_key text NOT NULL, value_type text NOT NULL, unit text NOT NULL,\n ordinal integer NOT NULL DEFAULT 1 CHECK(ordinal>0),\n confidence text NOT NULL CHECK(confidence IN ('confirmed','proposed','unknown')),\n number_value numeric, text_value text, boolean_value boolean, evidence_ref text,\n PRIMARY KEY(spec_id,attribute_key,ordinal),\n FOREIGN KEY(attribute_key,value_type,unit) REFERENCES public.mvp_material_attribute_types,\n CHECK((confidence='unknown' AND num_nonnulls(number_value,text_value,boolean_value)=0)\n OR (confidence<>'unknown' AND length(btrim(coalesce(evidence_ref,'')))>0\n AND num_nonnulls(number_value,text_value,boolean_value)=1\n AND ((value_type='number' AND number_value IS NOT NULL AND abs(number_value)<1e18)\n OR (value_type='text' AND text_value IS NOT NULL)\n OR (value_type='boolean' AND boolean_value IS NOT NULL))))\n);\nCREATE TABLE IF NOT EXISTS public.mvp_material_suppliers(\n supplier_id text PRIMARY KEY, name text NOT NULL CHECK(length(btrim(name))>0),\n origin text NOT NULL, external_identity text\n);\nCREATE TABLE IF NOT EXISTS public.mvp_material_manufacturers(\n manufacturer_id text PRIMARY KEY, name text NOT NULL CHECK(length(btrim(name))>0), origin text NOT NULL\n);\nCREATE TABLE IF NOT EXISTS public.mvp_material_variants(\n variant_id text PRIMARY KEY, material_id text NOT NULL, base_unit text NOT NULL,\n canonical_only boolean GENERATED ALWAYS AS (true) STORED,\n manufacturer_id text REFERENCES public.mvp_material_manufacturers,\n name text NOT NULL CHECK(length(btrim(name))>0), manufacturer_code text, barcode text,\n origin text NOT NULL, UNIQUE(variant_id,material_id,base_unit),\n FOREIGN KEY(material_id,base_unit,canonical_only)\n REFERENCES public.mvp_material_identities(material_id,base_unit,is_canonical)\n);\nCREATE TABLE IF NOT EXISTS public.mvp_material_offers(\n offer_id text PRIMARY KEY, supplier_id text NOT NULL REFERENCES public.mvp_material_suppliers,\n variant_id text NOT NULL, material_id text NOT NULL, base_unit text NOT NULL,\n supplier_sku text CHECK(length(btrim(supplier_sku))>0), original_name text NOT NULL, barcode text,\n UNIQUE(supplier_id,supplier_sku), UNIQUE(offer_id,supplier_id,material_id,base_unit),\n FOREIGN KEY(variant_id,material_id,base_unit) REFERENCES public.mvp_material_variants(variant_id,material_id,base_unit)\n);\nCREATE TABLE IF NOT EXISTS public.mvp_material_pack_versions(\n offer_id text NOT NULL REFERENCES public.mvp_material_offers, revision integer NOT NULL CHECK(revision>0),\n purchase_unit text NOT NULL CHECK(length(btrim(purchase_unit)) BETWEEN 1 AND 30),\n factor numeric NOT NULL CHECK(factor>0 AND factor<1e18 AND scale(factor)<=12),\n evidence_ref text NOT NULL CHECK(length(btrim(evidence_ref))>0),\n effective_from date NOT NULL,\n PRIMARY KEY(offer_id,revision), UNIQUE(offer_id,revision,purchase_unit,factor)\n);\nCREATE TABLE IF NOT EXISTS public.mvp_material_source_refs(\n ref_id text PRIMARY KEY, material_id text NOT NULL, base_unit text NOT NULL,\n original_card_key text NOT NULL, card_key text NOT NULL CHECK(card_key IN ('WC','WASH','SH','SH+','BATH','JAC','KIT','WM','WMETER','I-HG','INSTALL','BAXI')),\n source_line_id text NOT NULL CHECK(length(btrim(source_line_id))>0),\n original_name text NOT NULL, section text NOT NULL,\n quantity numeric NOT NULL CHECK(quantity>0 AND quantity<1e18 AND scale(quantity)<=12),\n recipe_blob text NOT NULL CHECK(recipe_blob ~ '^[a-f0-9]{40}$'),\n legacy_record jsonb CHECK(jsonb_typeof(legacy_record)='object'),\n UNIQUE(card_key,source_line_id),\n CHECK(original_card_key='SYS:'||card_key OR original_card_key=card_key),\n FOREIGN KEY(material_id,base_unit) REFERENCES public.mvp_material_identities(material_id,base_unit)\n);\nCREATE TABLE IF NOT EXISTS public.mvp_material_purchases(\n purchase_id uuid PRIMARY KEY, supplier_id text NOT NULL REFERENCES public.mvp_material_suppliers,\n document_number text CHECK(length(btrim(document_number))>0), document_date date NOT NULL,\n currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),\n total numeric NOT NULL CHECK(total>=0 AND total<1e18 AND scale(total)<=12),\n line_count integer NOT NULL CHECK(line_count BETWEEN 1 AND 1000),\n evidence_sha256 text NOT NULL UNIQUE CHECK(evidence_sha256 ~ '^[a-f0-9]{64}$'),\n content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[a-f0-9]{64}$'),\n actor_id text NOT NULL CHECK(length(btrim(actor_id))>0),\n created_at timestamptz NOT NULL DEFAULT now(),\n UNIQUE(supplier_id,document_date,document_number),\n UNIQUE(purchase_id,supplier_id)\n);\nCREATE INDEX IF NOT EXISTS mvp_material_purchase_content_idx ON public.mvp_material_purchases(content_sha256);\nCREATE TABLE IF NOT EXISTS public.mvp_material_purchase_lines(\n purchase_id uuid NOT NULL, supplier_id text NOT NULL, position integer NOT NULL CHECK(position>0),\n original_name text NOT NULL CHECK(length(btrim(original_name))>0),\n matched_material_id text NOT NULL, canonical_material_id text NOT NULL, base_unit text NOT NULL,\n purchase_unit text NOT NULL CHECK(length(btrim(purchase_unit))>0),\n quantity numeric NOT NULL CHECK(quantity>0 AND quantity<1e18 AND scale(quantity)<=12),\n factor numeric NOT NULL CHECK(factor>0 AND factor<1e18 AND scale(factor)<=12),\n normalized_quantity numeric GENERATED ALWAYS AS (quantity*factor) STORED,\n unit_price numeric CHECK(unit_price>=0 AND unit_price<1e18 AND scale(unit_price)<=12),\n discount numeric CHECK(discount>=0 AND discount<1e18 AND scale(discount)<=12),\n tax numeric CHECK(tax>=0 AND tax<1e18 AND scale(tax)<=12),\n tax_treatment text NOT NULL CHECK(tax_treatment IN ('UNKNOWN','INCLUDED','ADDED','NONE')),\n line_total numeric NOT NULL CHECK(line_total>=0 AND line_total<1e18 AND scale(line_total)<=12),\n offer_id text, pack_revision integer,\n PRIMARY KEY(purchase_id,position),\n FOREIGN KEY(purchase_id,supplier_id) REFERENCES public.mvp_material_purchases(purchase_id,supplier_id),\n FOREIGN KEY(matched_material_id,base_unit) REFERENCES public.mvp_material_identities(material_id,base_unit),\n FOREIGN KEY(canonical_material_id,base_unit) REFERENCES public.mvp_material_identities(material_id,base_unit),\n FOREIGN KEY(offer_id,supplier_id,canonical_material_id,base_unit) REFERENCES public.mvp_material_offers(offer_id,supplier_id,material_id,base_unit),\n FOREIGN KEY(offer_id,pack_revision,purchase_unit,factor) REFERENCES public.mvp_material_pack_versions(offer_id,revision,purchase_unit,factor),\n CHECK((offer_id IS NULL AND pack_revision IS NULL AND factor=1 AND purchase_unit=base_unit)\n OR (offer_id IS NOT NULL AND pack_revision IS NOT NULL)),\n CHECK(tax_treatment<>'NONE' OR tax IS NULL OR tax=0),\n CHECK(tax_treatment<>'INCLUDED' OR tax IS NULL OR tax<=line_total),\n CHECK(unit_price IS NULL OR discount IS NULL OR tax_treatment='UNKNOWN'\n OR (tax_treatment='ADDED' AND tax IS NULL)\n OR line_total=quantity*unit_price-discount+CASE WHEN tax_treatment='ADDED' THEN tax ELSE 0 END)\n);\nCREATE TABLE IF NOT EXISTS public.mvp_material_requests(\n request_key uuid PRIMARY KEY, actor_id text NOT NULL, operation text NOT NULL CHECK(operation IN ('purchase_commit','catalog_action')),\n payload_sha256 text NOT NULL CHECK(payload_sha256 ~ '^[a-f0-9]{64}$'),\n response jsonb NOT NULL CHECK(jsonb_typeof(response)='object'), created_at timestamptz NOT NULL DEFAULT now()\n);\nCREATE TABLE IF NOT EXISTS public.mvp_material_proposals(\n proposal_id uuid PRIMARY KEY, proposal_type text NOT NULL CHECK(proposal_type IN ('MATERIAL','ALIAS','SPEC','RECIPE_LINK','RECIPE_COMPONENT','RECIPE_NORM','DUPLICATE')),\n material_id text REFERENCES public.mvp_material_identities, card_key text,\n base_revision integer CHECK(base_revision>=0), payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),\n evidence_ref text NOT NULL CHECK(length(btrim(evidence_ref))>0), created_by text NOT NULL,\n status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','REJECTED','APPROVED','APPLIED')),\n reviewed_by text, reviewed_at timestamptz,\n CHECK((status='DRAFT' AND reviewed_by IS NULL AND reviewed_at IS NULL)\n OR (status<>'DRAFT' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)),\n CHECK(proposal_type NOT LIKE 'RECIPE_%' OR (card_key IS NOT NULL AND base_revision IS NOT NULL))\n);\nCREATE TABLE IF NOT EXISTS public.mvp_material_catalog_events(\n request_key uuid PRIMARY KEY REFERENCES public.mvp_material_requests,\n action text NOT NULL, entity_id text NOT NULL,\n material_id text REFERENCES public.mvp_material_identities,\n actor_id text NOT NULL, evidence_ref text NOT NULL CHECK(length(btrim(evidence_ref))>0),\n before_state jsonb, after_state jsonb NOT NULL CHECK(jsonb_typeof(after_state)='object'),\n created_at timestamptz NOT NULL DEFAULT now()\n);\n-- Purchase facts and catalog events are append-only. Activation is NOT part of this file.\nCREATE OR REPLACE FUNCTION public.mvp_material_purchase_fence() RETURNS trigger LANGUAGE plpgsql AS $f$\nBEGIN\n IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'MAT01_IMMUTABLE_PURCHASE'; END IF;\n PERFORM 1 FROM public.mvp_material_authority WHERE id=1 AND phase='CLEAN' FOR SHARE;\n IF NOT FOUND THEN RAISE EXCEPTION 'MAT01_WRITER_BLOCKED'; END IF;\n RETURN NEW;\nEND $f$;\nDROP TRIGGER IF EXISTS mvp_material_purchase_guard ON public.mvp_material_purchases;\nCREATE TRIGGER mvp_material_purchase_guard BEFORE INSERT OR UPDATE OR DELETE ON public.mvp_material_purchases FOR EACH ROW EXECUTE FUNCTION public.mvp_material_purchase_fence();\nDROP TRIGGER IF EXISTS mvp_material_purchase_line_guard ON public.mvp_material_purchase_lines;\nCREATE TRIGGER mvp_material_purchase_line_guard BEFORE INSERT OR UPDATE OR DELETE ON public.mvp_material_purchase_lines FOR EACH ROW EXECUTE FUNCTION public.mvp_material_purchase_fence();\nDROP TRIGGER IF EXISTS mvp_material_request_guard ON public.mvp_material_requests;\nCREATE TRIGGER mvp_material_request_guard BEFORE INSERT OR UPDATE OR DELETE ON public.mvp_material_requests FOR EACH ROW EXECUTE FUNCTION public.mvp_material_purchase_fence();\nDROP TRIGGER IF EXISTS mvp_material_catalog_event_guard ON public.mvp_material_catalog_events;\nCREATE TRIGGER mvp_material_catalog_event_guard BEFORE INSERT OR UPDATE OR DELETE ON public.mvp_material_catalog_events FOR EACH ROW EXECUTE FUNCTION public.mvp_material_purchase_fence();\nCREATE OR REPLACE FUNCTION public.mvp_material_purchase_balance() RETURNS trigger LANGUAGE plpgsql AS $f$\nBEGIN\n IF NOT EXISTS(SELECT 1 FROM public.mvp_material_purchases p JOIN\n (SELECT count(*) AS n,coalesce(sum(line_total),0) AS total FROM public.mvp_material_purchase_lines WHERE purchase_id=NEW.purchase_id) x\n ON x.n=p.line_count AND x.total=p.total WHERE p.purchase_id=NEW.purchase_id)\n THEN RAISE EXCEPTION 'MAT01_PURCHASE_UNBALANCED'; END IF;\n RETURN NULL;\nEND $f$;\nDROP TRIGGER IF EXISTS mvp_material_purchase_balance_header ON public.mvp_material_purchases;\nCREATE CONSTRAINT TRIGGER mvp_material_purchase_balance_header AFTER INSERT ON public.mvp_material_purchases DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.mvp_material_purchase_balance();\nDROP TRIGGER IF EXISTS mvp_material_purchase_balance_line ON public.mvp_material_purchase_lines;\nCREATE CONSTRAINT TRIGGER mvp_material_purchase_balance_line AFTER INSERT ON public.mvp_material_purchase_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.mvp_material_purchase_balance();\nCREATE OR REPLACE VIEW public.mvp_material_price_history AS\n SELECT p.purchase_id,p.supplier_id,p.document_date,p.currency,l.position,l.matched_material_id,l.canonical_material_id,\n l.offer_id,l.base_unit,l.line_total AS price_numerator,l.normalized_quantity AS price_denominator\n FROM public.mvp_material_purchases p JOIN public.mvp_material_purchase_lines l USING(purchase_id);\n-- No public grants. Real authority activation, private importer, and rollback executor remain separate gates.\n";
const realTarget=Object.freeze({project:'proud-hat-90291191',branch:'br-crimson-hat-b9kwg7n6',endpoint:'ep-withered-star-b9k7o59n',host:'ep-withered-star-b9k7o59n.c-7.eu-central-1.aws.neon.tech',database:'vbos_mvp_clean',role:'vbos_mywork_test_owner'});
const testTarget=Object.freeze({project:'SYNTHETIC',branch:'SYNTHETIC',endpoint:'SYNTHETIC',host:'127.0.0.1',database:'vbos_material_standard_ci',role:'postgres'});
function planFor(target,packet,permit,observations,p,sourceCommit,approvalManifestSha256){
 const fail=code=>{throw Error('MAT01_CONNECTOR_'+code);};const need=(ok,code)=>{if(!ok)fail(code);};
const settings=["SET LOCAL lock_timeout='5s'","SET LOCAL statement_timeout='60s'","SET LOCAL TimeZone='UTC'","SET LOCAL search_path=public,pg_catalog","SET LOCAL row_security=off"];
const literal=v=>{
 if(v===null)return 'NULL';
 if(typeof v==='boolean')return v?'TRUE':'FALSE';
 if(typeof v==='number'){need(Number.isSafeInteger(v),'PARAMETER');return String(v);}
 need(typeof v==='string'&&v.isWellFormed()&&!v.includes('\u0000'),'PARAMETER');
 return "E'"+v.replace(/\\/g,'\\\\').replace(/'/g,"''")+"'";
};
const json=v=>literal(JSON.stringify(v))+'::jsonb';
const ident=v=>{need(typeof v==='string'&&v.length>0&&v.isWellFormed()&&!v.includes('\u0000'),'IDENTIFIER');return '"'+v.replace(/"/g,'""')+'"';};
const relation=r=>ident(r.s)+'.'+ident(r.t);
const check=(condition,code)=>"IF ("+condition+") IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'MAT01_CONNECTOR_"+code+"'; END IF;";
const scalar=sql=>'('+sql+')';
const doBlock=(body,declare='')=>{
 const program=(declare?'DECLARE '+declare+'\n':'')+'BEGIN\n'+body+'\nEND';
 let tag='$mat01_'+createHash('sha256').update(program).digest('hex').slice(0,24)+'$';
 while(program.includes(tag))tag=tag.slice(0,-1)+'x$';
 return 'DO '+tag+'\n'+program+'\n'+tag;
};
const boundary=readOnly=>"current_database()="+literal(target.database)+" AND current_user="+literal(target.role)+" AND session_user=current_user AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999 AND current_setting('transaction_read_only')="+literal(readOnly?'on':'off')+" AND current_setting('server_encoding')='UTF8'";
const cleanMarkers="SELECT count(*)=1 AND count(*) FILTER(WHERE phase='CLEAN' AND nullif(master_snapshot_hash,'') IS NOT NULL AND nullif(dependency_receipt_hash,'') IS NOT NULL)=1 FROM public.mvp_masters_services_authority";
const sameRows=(query,rows)=>{
 const actual="(SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY to_jsonb(q)::text),'[]'::jsonb) FROM ("+query+") q)";
 const expected="(SELECT coalesce(jsonb_agg(v ORDER BY v::text),'[]'::jsonb) FROM jsonb_array_elements("+json(rows)+") v)";
 return actual+' IS NOT DISTINCT FROM '+expected;
};
function inventory(rows){
 need(Array.isArray(rows)&&rows.length<=250,'INVENTORY');
 const seen=new Set();
 for(const r of rows){
  need(r&&Object.keys(r).sort().join(',')==='k,s,t'&&['r','p','S'].includes(r.k)&&typeof r.s==='string'&&typeof r.t==='string'&&!r.s.startsWith('pg_')&&!['pg_catalog','information_schema'].includes(r.s)&&!(r.s==='public'&&r.t.startsWith('mvp_material_')),'INVENTORY');
  relation(r);const k=JSON.stringify([r.s,r.t]);need(!seen.has(k),'INVENTORY');seen.add(k);
 }
 return rows;
}
function protectedChecks(obs){
 const rows=inventory(obs.rows);
 const hash=protectedObservationDigest(rows,obs.values,obs.schema);
 need(hash===obs.protectedSha256,'PROTECTED_DIGEST');
 return [
  check(sameRows(protectedInventoryQuery(),rows),'INVENTORY_DRIFT'),
  ...rows.map((r,i)=>check(sameRows(protectedRowQuery(r),[obs.values[i]]),'PROTECTED_DRIFT')),
  check(scalar(materialStructuralQuery(false))+'='+literal(obs.schema),'PROTECTED_SCHEMA_DRIFT'),
  check(scalar(cleanMarkers),'MS6_CLEAN_REQUIRED')
 ].join('\n');
}
const allTables=['identities','aliases','specs','attribute_types','attributes','suppliers','manufacturers','variants','offers','pack_versions','source_refs','purchases','purchase_lines','requests','proposals','catalog_events','sequences','imports'];
const table=n=>'public.mvp_material_'+n;
// Compile only the exact INSERT grammar emitted by the existing canonical
// materialSeedOperations. Values never become SQL syntax or identifiers.
function seedPlan(p){
 const inserts=[],matches=new Map(allTables.map(n=>[n,new Map()]));
 for(const {sql,params} of materialSeedOperations(p)){
  const m=/^INSERT INTO public\.mvp_material_([a-z_]+)(?:\(([a-z_,]+)\))? VALUES\(([^)]+)\)( ON CONFLICT DO NOTHING)?$/.exec(sql);
  need(m&&matches.has(m[1])&&m[1]!=='imports','SEED_GRAMMAR');
  const n=m[1],cols=m[2]?.split(',')??(n==='attribute_types'?['attribute_key','value_type','unit']:null);
  const tokens=m[3].split(',');
  need(cols&&cols.length===tokens.length&&new Set(cols).size===cols.length&&cols.every(c=>/^[a-z_]+$/.test(c))&&(!m[4]||n==='attribute_types'),'SEED_GRAMMAR');
  const used=[];
  const vals=tokens.map((x,i)=>{
   if(x==='1'){need(n==='specs'&&cols[i]==='revision','SEED_GRAMMAR');return '1';}
   if(x==="'OWNER_IMPORT'"){need(n==='aliases'&&cols[i]==='origin','SEED_GRAMMAR');return literal('OWNER_IMPORT');}
   const k=/^\$([1-9]\d*)$/.exec(x);
   need(k&&Number(k[1])<=params.length,'SEED_GRAMMAR');used.push(Number(k[1]));return literal(params[Number(k[1])-1]);
  });
  need(used.length===params.length&&new Set(used).size===params.length,'SEED_GRAMMAR');
  const insert='INSERT INTO '+table(n)+'('+cols.map(ident).join(',')+') VALUES('+vals.join(',')+')'+(m[4]||'');
  let predicates=cols.map((c,i)=>ident(c)+' IS NOT DISTINCT FROM '+vals[i]);
  // Preserve exact decimal text as the direct importer checks it.
  for(const c of ['quantity','number_value'])if(cols.includes(c)){
   const i=cols.indexOf(c);if(vals[i]!=='NULL')predicates.push(ident(c)+'::text IS NOT DISTINCT FROM '+vals[i]);
  }
  if(n==='identities')predicates.push('revision=1');
  if(n==='aliases'&&!cols.includes('status'))predicates.push("status='active'",'legacy_record IS NULL');
  if(n==='aliases'&&!cols.includes('language_code'))predicates.push('language_code IS NULL');
  const byTable=matches.get(n);
  if(byTable.has(insert))need(n==='attribute_types','SEED_DUPLICATE');
  else{byTable.set(insert,predicates.join(' AND '));inserts.push(insert+';');}
 }
 const checks=[];
 for(const [n,rows] of matches){
  if(n==='imports')continue;
  checks.push(check('(SELECT count(*) FROM '+table(n)+')='+rows.size,'READBACK_COUNT'));
  for(const pred of rows.values())checks.push(check('(SELECT count(*) FROM '+table(n)+' WHERE '+pred+')=1','READBACK_FIELD'));
 }
 return {inserts:inserts.join('\n'),checks:checks.join('\n')};
}
function buildPlan({packet,permit,observations,p,sourceCommit}){
 const obs=observations,protect=protectedChecks(obs);
 need(obs.protectedSha256===permit.protectedSha256,'PROTECTED_DIGEST');
 const key=literal(packet.importKey),checksum=literal(p.checksum),expiry=literal(permit.expiresAt);
 const current=()=>check('clock_timestamp()<'+expiry+'::timestamptz','EXPIRY');
 const proof={packetSha256:privatePacketDigest(packet),sourceCommit,target,protectedSha256:obs.protectedSha256,recoveryReceiptSha256:permit.recoveryReceiptSha256,fenceReceiptSha256:permit.fenceReceiptSha256,transport:'STANDARD_CONNECTOR_V1',approvalManifestSha256};
 const schema=materialStructuralQuery(true);
 const schemaCheck=check(scalar(schema)+'=material_schema','MATERIAL_SCHEMA_DRIFT');
 const authority=(initial)=>check("(SELECT count(*)=1 AND count(*) FILTER(WHERE id=1 AND phase='BLOCKED' AND fence_receipt_sha256 IS NULL AND snapshot_sha256 IS NOT DISTINCT FROM "+(initial?'NULL':checksum)+")=1 FROM public.mvp_material_authority)",'AUTHORITY');
 const ledger=check("(SELECT count(*)=1 AND count(*) FILTER(WHERE import_key="+key+"::uuid AND source_system="+literal(p.sourceSystem)+" AND as_of="+literal(p.asOf)+"::timestamptz AND source_sha256="+checksum+" AND field_manifest=expected_manifest)=1 FROM public.mvp_material_imports)",'REPLAY_PROOF');
 const empty=allTables.map(n=>check('NOT EXISTS(SELECT 1 FROM '+table(n)+')','TARGET_OCCUPIED')).join('\n');
 const seed=seedPlan(p);
 const tables=obs.rows.filter(r=>r.k!=='S');
 const body=[
  check(boundary(false)+" AND current_setting('transaction_isolation')='serializable'",'TARGET'),
  current(),'PERFORM pg_advisory_xact_lock(20261203,1);',
  check(sameRows(protectedInventoryQuery(),obs.rows),'INVENTORY_DRIFT'),
  tables.length?'LOCK TABLE '+tables.map(relation).join(',')+' IN SHARE MODE;':'',
  protect,
  'replayed := '+scalar(materialLaneQuery())+'<>0;',
  'IF NOT replayed THEN EXECUTE '+literal(privateMigrationBody())+'; END IF;',
  'SELECT digest INTO material_schema FROM ('+schema+') q;',
  check("material_schema ~ '^[a-f0-9]{64}$'",'MATERIAL_SCHEMA'),
  'expected_manifest := '+json({tables:p.manifest,approvalSha256:p.authorityDigest})+" || jsonb_build_object('privateExecution',"+json(proof)+" || jsonb_build_object('schemaSha256',material_schema));",
  'IF replayed THEN',
  check("to_regclass('public.mvp_material_imports') IS NOT NULL",'TARGET_OCCUPIED'),
  authority(false),ledger,
  'ELSE',authority(true),empty,seed.inserts,seed.checks,
  "INSERT INTO public.mvp_material_imports(import_key,source_system,as_of,source_sha256,field_manifest) VALUES("+key+"::uuid,"+literal(p.sourceSystem)+','+literal(p.asOf)+'::timestamptz,'+checksum+',expected_manifest);',
  "UPDATE public.mvp_material_authority SET snapshot_sha256="+checksum+" WHERE id=1 AND phase='BLOCKED';",
  'END IF;',
  seed.checks,ledger,authority(false),schemaCheck,protect,current(),
  "PERFORM set_config('vbos.mat01_connector_receipt',CASE WHEN replayed THEN 'REPLAYED' ELSE 'IMPORTED' END,true);"
 ].join('\n');
 const plan=["SET TRANSACTION ISOLATION LEVEL SERIALIZABLE READ WRITE",...settings,doBlock(body,'replayed boolean; material_schema text; expected_manifest jsonb;'),"SELECT current_setting('vbos.mat01_connector_receipt',true) AS status"];
 need(plan.reduce((n,s)=>n+encodeURIComponent(s).replace(/%[0-9A-F]{2}/g,'x').length,0)<=4*1024*1024,'PLAN_SIZE');
 return plan;
}

return buildPlan({packet,permit,observations,p,sourceCommit});
}
const exactKeys=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===k.slice().sort().join('|');
export const standardManifestDigest=m=>digest(m);
export const standardPacketDigest=privatePacketDigest;
export const standardProtectedObservationDigest=protectedObservationDigest;
export const standardInventoryQuery=protectedInventoryQuery;
export const standardRowQuery=protectedRowQuery;
export const standardStructuralQuery=()=>materialStructuralQuery(false);
export const standardTarget=mode=>{if(mode==='SYNTHETIC_STANDARD')return {...testTarget};if(mode==='OWNER_STANDARD')return {...realTarget};fail('MODE');};
export function compileStandardMaterialPlan({packet,manifest,approvedManifestSha256,sourceCommit,observations,now=Date.now()}){
 // The exact manifest digest is externally approved by the owner in the supervised
 // invocation, not an independent digital signature. This pure compiler grants no permission.
 if(!exactKeys(packet,['snapshot','approval','importKey'])||typeof packet.importKey!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(packet.importKey))fail('PACKET');
 if(!exactKeys(manifest,['version','mode','sourceCommit','packetSha256','target','protectedSha256','recoveryReceiptSha256','fenceReceiptSha256','expiresAt']))fail('MANIFEST');
 if(manifest.version!==1||!['SYNTHETIC_STANDARD','OWNER_STANDARD'].includes(manifest.mode))fail('MODE');
 const target=standardTarget(manifest.mode);
 if(stable(target)!==stable(manifest.target))fail('TARGET');
 if(typeof sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(sourceCommit)||manifest.sourceCommit!==sourceCommit)fail('SOURCE');
 if(!sha(approvedManifestSha256)||digest(manifest)!==approvedManifestSha256)fail('MANIFEST_APPROVAL');
 if(!sha(manifest.packetSha256)||manifest.packetSha256!==privatePacketDigest(packet))fail('PACKET_DIGEST');
 if(!sha(manifest.protectedSha256)||!sha(manifest.recoveryReceiptSha256)||!sha(manifest.fenceReceiptSha256))fail('RECEIPTS');
 if(typeof manifest.expiresAt!=='string'||!Number.isFinite(Date.parse(manifest.expiresAt))||new Date(manifest.expiresAt).toISOString()!==manifest.expiresAt||Date.parse(manifest.expiresAt)<=now||Date.parse(manifest.expiresAt)>now+3600000)fail('EXPIRY');
 if(manifest.mode==='SYNTHETIC_STANDARD'?packet.snapshot?.sourceSystem!=='SYNTHETIC':!['LEGACY_GOOGLE','LEGACY_SUPABASE'].includes(packet.snapshot?.sourceSystem))fail('SOURCE_KIND');
 const p=prepareMaterialSnapshot(packet.snapshot,packet.approval);
 if(!observations||observations.protectedSha256!==manifest.protectedSha256)fail('PROTECTED_DIGEST');
 const sql_statements=planFor(target,packet,manifest,observations,p,sourceCommit,approvedManifestSha256);
 return {target,sql_statements,counts:{historical:29,canonical:28,refs:84},authority:'BLOCKED'};
}
