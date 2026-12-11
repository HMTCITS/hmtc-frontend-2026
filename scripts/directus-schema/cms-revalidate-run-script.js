/**
 * Paste this file's contents into a Directus 11.1.2 Flow "Run Script".
 *
 * Run Script has no Node modules, Web Crypto, or TextEncoder. This is a small
 * self-contained HMAC-SHA256 implementation over ASCII JSON (the contract's
 * collection names, UUIDs, and integer IDs are ASCII).
 *
 * Set CMS_REVALIDATE_SECRET on the Directus container and allow-list it with
 * FLOWS_ENV_ALLOW_LIST. The script is identical in every Flow.
 */
module.exports = function (data) {
  var trigger = data.$trigger || {};
  var collection = trigger.collection;
  var secret = data.$env && data.$env.CMS_REVALIDATE_SECRET;
  var keys = Array.isArray(trigger.keys)
    ? trigger.keys
    : trigger.key !== undefined
      ? [trigger.key]
      : [];

  if (
    collection !== 'cms_pages' &&
    collection !== 'cms_page_redirects' &&
    collection !== 'cms_site_settings'
  ) {
    throw new Error('Unexpected collection in Directus event');
  }

  if (
    !Array.isArray(keys) ||
    keys.length < 1 ||
    keys.length > 100 ||
    !keys.every(function (key) {
      return (
        (typeof key === 'string' &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            key,
          )) ||
        (typeof key === 'number' && Number.isSafeInteger(key))
      );
    })
  ) {
    throw new Error('Expected 1–100 UUID or integer keys in $trigger.key(s)');
  }
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('CMS_REVALIDATE_SECRET is not available in Flow $env');
  }

  var body = JSON.stringify({ collection: collection, keys: keys });
  return { body: body, signature: hmacSha256(body, secret) };

  function asciiBytes(value) {
    var bytes = [];
    for (var i = 0; i < value.length; i += 1) {
      var code = value.charCodeAt(i);
      if (code > 127) throw new Error('HMAC input must be ASCII');
      bytes.push(code);
    }
    return bytes;
  }

  function rotateRight(value, count) {
    return (value >>> count) | (value << (32 - count));
  }

  function sha256(input) {
    var constants = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
      0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
      0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
      0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
      0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
      0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
      0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
      0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
      0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    var state = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
      0x1f83d9ab, 0x5be0cd19,
    ];
    var bytes = input.slice();
    var bitLength = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    var high = Math.floor(bitLength / 0x100000000);
    var low = bitLength >>> 0;
    bytes.push(
      (high >>> 24) & 255,
      (high >>> 16) & 255,
      (high >>> 8) & 255,
      high & 255,
      (low >>> 24) & 255,
      (low >>> 16) & 255,
      (low >>> 8) & 255,
      low & 255,
    );

    for (var offset = 0; offset < bytes.length; offset += 64) {
      var words = [];
      for (var index = 0; index < 16; index += 1) {
        var position = offset + index * 4;
        words[index] =
          (bytes[position] << 24) |
          (bytes[position + 1] << 16) |
          (bytes[position + 2] << 8) |
          bytes[position + 3];
      }
      for (var word = 16; word < 64; word += 1) {
        var x = words[word - 15];
        var y = words[word - 2];
        var sigma0 = rotateRight(x, 7) ^ rotateRight(x, 18) ^ (x >>> 3);
        var sigma1 = rotateRight(y, 17) ^ rotateRight(y, 19) ^ (y >>> 10);
        words[word] =
          (words[word - 16] + sigma0 + words[word - 7] + sigma1) >>> 0;
      }

      var a = state[0];
      var b = state[1];
      var c = state[2];
      var d = state[3];
      var e = state[4];
      var f = state[5];
      var g = state[6];
      var h = state[7];
      for (var round = 0; round < 64; round += 1) {
        var bigSigma1 =
          rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
        var choose = (e & f) ^ (~e & g);
        var temp1 =
          (h + bigSigma1 + choose + constants[round] + words[round]) >>> 0;
        var bigSigma0 =
          rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
        var majority = (a & b) ^ (a & c) ^ (b & c);
        var temp2 = (bigSigma0 + majority) >>> 0;
        h = g;
        g = f;
        f = e;
        e = (d + temp1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (temp1 + temp2) >>> 0;
      }
      state = [
        (state[0] + a) >>> 0,
        (state[1] + b) >>> 0,
        (state[2] + c) >>> 0,
        (state[3] + d) >>> 0,
        (state[4] + e) >>> 0,
        (state[5] + f) >>> 0,
        (state[6] + g) >>> 0,
        (state[7] + h) >>> 0,
      ];
    }
    return state.reduce(function (output, value) {
      return output + ('00000000' + (value >>> 0).toString(16)).slice(-8);
    }, '');
  }

  function hmacSha256(message, secret) {
    var key = asciiBytes(secret);
    if (key.length > 64) key = digestBytes(sha256(key));
    while (key.length < 64) key.push(0);
    var inner = key.map(function (value) {
      return value ^ 0x36;
    });
    var outer = key.map(function (value) {
      return value ^ 0x5c;
    });
    var innerDigest = sha256(inner.concat(asciiBytes(message)));
    return sha256(outer.concat(digestBytes(innerDigest)));
  }

  function digestBytes(hex) {
    var bytes = [];
    for (var index = 0; index < hex.length; index += 2) {
      bytes.push(parseInt(hex.slice(index, index + 2), 16));
    }
    return bytes;
  }
};
