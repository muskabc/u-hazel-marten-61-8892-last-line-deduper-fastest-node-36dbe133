// Last-Line Deduper: keep each distinct line at its last occurrence.
//
// One backward pass over the input bytes. Lines are met from the end of
// the file, so the first time a line is met is its last occurrence, and
// kept lines are written into the tail of the output buffer, which puts
// them in the order of those last occurrences with no second pass.
//
// Distinctness is decided by an open-addressing table keyed by a 32-bit
// hash of the line. Short lines are hashed over every byte; a long line
// is hashed over its last 48 bytes plus 16 bytes at its start and 16 at
// its middle, so scanning a long line costs a plain byte loop. Whenever
// a hash matches a line already in the table the two lines are compared
// byte for byte (natively for long lines), so a hash collision can only
// cost time, never correctness: two lines are the same only when all
// their bytes are equal. Everything is byte-level, so a byte-order mark,
// combining accents, trailing blanks and other line-separator characters
// are ordinary bytes, and only LF ends a line.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const names = readdirSync('/input');
let name = names[0];
for (const candidate of names) {
  if (candidate.endsWith('.in')) { name = candidate; break; }
}
const buf = readFileSync('/input/' + name);
const size = buf.length;
const out = Buffer.allocUnsafe(size);
let w = size;

if (size > 0) {
  // Table sized from the file size, grown if distinct lines fill it.
  let cap = 1024;
  while (cap < size / 8) cap <<= 1;
  let mask = cap - 1;
  let shift = 32 - Math.log2(cap);
  let limit = cap * 0.7;
  let slots = new Int32Array(cap);   // line start + 1, 0 = empty
  let hashes = new Int32Array(cap);  // hash of the line in each slot
  let used = 0;

  let end = size - 1; // index of the LF ending the current line
  let i = end - 1;
  for (;;) {
    let h = 0x811c9dc5 | 0;
    let cnt = 0;
    while (i >= 0 && buf[i] !== 10 && cnt < 48) {
      h = Math.imul(h ^ buf[i], 0x01000193);
      i--;
      cnt++;
    }
    if (i >= 0 && buf[i] !== 10) {
      // Long line: finish the scan without hashing, then mix in the
      // start and the middle of the line.
      while (i >= 0 && buf[i] !== 10) i--;
      const s0 = i + 1;
      const mid = s0 + ((end - s0) >> 1) - 8;
      for (let j = 0; j < 16; j++) h = Math.imul(h ^ buf[s0 + j], 0x01000193);
      for (let j = 0; j < 16; j++) h = Math.imul(h ^ buf[mid + j], 0x01000193);
    }
    const s = i + 1;
    const len = end - s;
    const hh = h ^ len;
    let idx = Math.imul(hh, 0x9e3779b1) >>> shift;
    for (;;) {
      const cand = slots[idx];
      if (cand === 0) {
        slots[idx] = s + 1;
        hashes[idx] = hh;
        w -= len + 1;
        // Short lines are copied byte by byte: for a handful of bytes
        // that beats a native copy call; long lines go through copy.
        if (len < 32) {
          for (let j = 0; j <= len; j++) out[w + j] = buf[s + j];
        } else {
          buf.copy(out, w, s, end + 1);
        }
        if (++used > limit) {
          const oldSlots = slots;
          const oldHashes = hashes;
          cap <<= 1;
          mask = cap - 1;
          shift--;
          limit = cap * 0.7;
          slots = new Int32Array(cap);
          hashes = new Int32Array(cap);
          for (let k = 0; k < oldSlots.length; k++) {
            const v = oldSlots[k];
            if (v === 0) continue;
            let ni = Math.imul(oldHashes[k], 0x9e3779b1) >>> shift;
            while (slots[ni] !== 0) ni = (ni + 1) & mask;
            slots[ni] = v;
            hashes[ni] = oldHashes[k];
          }
        }
        break;
      }
      if (hashes[idx] === hh) {
        const cs = cand - 1;
        let same = buf[cs + len] === 10;
        if (same && len > 48) {
          same = buf.compare(buf, cs, cs + len, s, s + len) === 0;
        } else if (same) {
          for (let j = 0; j < len; j++) {
            if (buf[cs + j] !== buf[s + j]) { same = false; break; }
          }
        }
        if (same) break; // met before from the end: not the last copy
      }
      idx = (idx + 1) & mask;
    }
    if (i < 0) break;
    end = i;
    i--;
  }
}

writeFileSync('/output/' + name.replace(/\.in$/, '.out'), out.subarray(w));
