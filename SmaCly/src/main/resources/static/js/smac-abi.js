/* SmaC ABI constructor encoder: no network, wallet, or external dependencies.
 * Supports Solidity ABI elementary types, tuples and bounded arrays.
 * Input is validated before any wallet transaction is prepared.
 */
'use strict';
(() => {
  const assert = (ok, msg) => { if (!ok) throw Error(msg); };
  const WORD = 64;
  const MAX_DATA_BYTES = 64 * 1024;
  const MAX_ARRAY = 128;
  const strip0x = value => String(value).startsWith('0x') ? String(value).slice(2) : String(value);
  const num = value => {
    assert(typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint', 'Integer must be decimal or hexadecimal');
    if (typeof value === 'number') assert(Number.isSafeInteger(value), 'Unsafe JSON number: use a quoted decimal string');
    const text = String(value).trim();
    assert(/^-?(?:0x[0-9a-fA-F]+|[0-9]+)$/.test(text), 'Invalid integer syntax');
    return text.startsWith('-0x') ? -BigInt(text.slice(1)) : BigInt(text);
  };
  const word = value => { assert(value >= 0n && value < (1n << 256n), 'ABI integer out of range'); return value.toString(16).padStart(WORD, '0'); };
  const padRight = value => value.padEnd(Math.ceil(value.length / WORD) * WORD, '0');
  const hexBytes = (value, max) => {
    const data = strip0x(value);
    assert(/^(?:[0-9a-fA-F]{2})*$/.test(data), 'Bytes must be even-length hexadecimal');
    assert(data.length / 2 <= max, 'Bytes exceed allowed length');
    return data.toLowerCase();
  };
  function parseType(descriptor, depth = 0) {
    assert(depth <= 8 && descriptor && typeof descriptor.type === 'string', 'Malformed ABI parameter');
    const raw = descriptor.type.trim();
    const suffix = /\[(\d*)\]/g;
    const base = raw.replace(suffix, '');
    assert(/^((?:u?int(?:[0-9]{1,3})?)|bool|address|bytes(?:[1-9]|[12][0-9]|3[0-2])?|string|tuple)$/.test(base), 'Unsupported ABI type: ' + raw);
    let node;
    if (base === 'tuple') {
      assert(Array.isArray(descriptor.components) && descriptor.components.length <= 32, 'Tuple components missing or too large');
      node = {kind:'tuple', children: descriptor.components.map(x => parseType(x, depth + 1)), components:descriptor.components};
    } else {
      node = {kind: base};
      const match = /^(u?int)(\d+)$/.exec(base);
      if (match) assert(Number(match[2]) >= 8 && Number(match[2]) <= 256 && Number(match[2]) % 8 === 0, 'Invalid ABI integer width');
    }
    let consumed = base.length;
    for (const match of raw.slice(base.length).matchAll(/\[(\d*)\]/g)) {
      const len = match[1] === '' ? null : Number(match[1]);
      assert(len === null || Number.isSafeInteger(len) && len >= 0 && len <= MAX_ARRAY, 'Invalid array length');
      node = {kind:'array', child:node, length:len};
      consumed += match[0].length;
    }
    assert(consumed === raw.length, 'Malformed ABI array type');
    return node;
  }
  function dynamic(node) {
    if (node.kind === 'string' || node.kind === 'bytes' || node.kind === 'array' && node.length === null) return true;
    if (node.kind === 'array') return dynamic(node.child);
    if (node.kind === 'tuple') return node.children.some(dynamic);
    return false;
  }
  function size(node) {
    assert(!dynamic(node), 'Dynamic ABI node has no static size');
    if (node.kind === 'tuple') return node.children.reduce((sum, n) => sum + size(n), 0);
    if (node.kind === 'array') return node.length * size(node.child);
    return 32;
  }
  function itemsValue(node, input) {
    let value = input;
    if (typeof input === 'string') {
      try { value = JSON.parse(input); } catch { throw Error('Arrays and tuples require JSON syntax'); }
    }
    if (node.kind === 'tuple' && value && typeof value === 'object' && !Array.isArray(value)) {
      return node.components.map((c,i) => { assert(c.name && Object.hasOwn(value,c.name), 'Missing tuple field '+(c.name || i)); return value[c.name]; });
    }
    assert(Array.isArray(value), 'Array/tuple constructor input must be JSON array');
    if (node.kind === 'tuple') assert(value.length === node.children.length, 'Tuple field count mismatch');
    else assert(value.length <= MAX_ARRAY && (node.length === null || value.length === node.length), 'Array length mismatch');
    return value;
  }
  function encodeTuple(children, values) {
    assert(children.length === values.length, 'ABI parameter count mismatch');
    let offset = children.reduce((total, node) => total + (dynamic(node) ? 32 : size(node)), 0);
    let head = '', tail = '';
    children.forEach((node,i) => {
      const encoded = encodeNode(node, values[i]);
      if (dynamic(node)) { head += word(BigInt(offset)); tail += encoded; offset += encoded.length / 2; }
      else head += encoded;
      assert((head.length + tail.length) / 2 <= MAX_DATA_BYTES, 'Constructor data exceeds size cap');
    });
    return head + tail;
  }
  function encodeNode(node, input) {
    const kind = node.kind;
    if (kind === 'tuple') return encodeTuple(node.children, itemsValue(node, input));
    if (kind === 'array') {
      const arr = itemsValue(node, input);
      const encoded = encodeTuple(arr.map(() => node.child), arr);
      return node.length === null ? word(BigInt(arr.length)) + encoded : encoded;
    }
    if (kind === 'bool') {
      assert(input === true || input === false || input === 'true' || input === 'false', 'Boolean must be true/false');
      return word(input === true || input === 'true' ? 1n : 0n);
    }
    if (kind === 'address') {
      assert(/^0x[0-9a-fA-F]{40}$/.test(String(input)), 'Invalid EVM address');
      return String(input).slice(2).toLowerCase().padStart(WORD,'0');
    }
    if (kind === 'string') {
      assert(typeof input === 'string', 'Expected a string');
      const bytes = new TextEncoder().encode(input);
      assert(bytes.length <= 16384, 'String too long');
      return word(BigInt(bytes.length)) + padRight(Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join(''));
    }
    if (kind === 'bytes') {
      const h = hexBytes(input, 16384);
      return word(BigInt(h.length/2)) + padRight(h);
    }
    if (/^bytes\d+$/.test(kind)) {
      const length = Number(kind.slice(5));
      const h = hexBytes(input, length);
      assert(h.length === length * 2, 'Expected exactly '+length+' bytes');
      return h.padEnd(WORD,'0');
    }
    if (/^(u?int)(\d*)$/.test(kind)) {
      const signed = kind.startsWith('int');
      const bits = Number(kind.match(/\d+$/)?.[0] || 256);
      const v = num(input);
      const min = signed ? -(1n << BigInt(bits-1)) : 0n;
      const max = signed ? (1n << BigInt(bits-1)) - 1n : (1n << BigInt(bits)) - 1n;
      assert(v >= min && v <= max, 'Value outside '+kind+' range');
      return word(v < 0n ? (1n << 256n) + v : v);
    }
    throw Error('Unsupported ABI type: '+kind);
  }
  function encodeConstructor(descriptors, values) {
    assert(Array.isArray(descriptors) && descriptors.length <= 32 && Array.isArray(values), 'Invalid ABI constructor');
    const nodes = descriptors.map(x => parseType(x));
    const encoded = encodeTuple(nodes, values);
    assert(encoded.length/2 <= MAX_DATA_BYTES, 'Constructor encoding exceeds maximum allowed size');
    return '0x' + encoded;
  }
  const api = Object.freeze({parseType, dynamic, encodeConstructor});
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.SmaCAbi = api;
})();
