// Fastest top-10 word frequency in Node.
//
// Words are lowercase a-z runs; every other byte separates them. The
// answer is the ten most frequent words, count descending, then word
// ascending in byte order.
//
// Counting avoids allocating a string per word:
//  - Words of up to 3 letters index a direct count array by their
//    base-27 digit value (a=1 .. z=26), so "ab" is 1*27+2.
//  - Words of 4 to 10 letters are packed into one exact integer with
//    the same base-27 digits, left-aligned by multiplying by
//    27^(10-length). Left alignment makes numeric order of packed
//    keys equal lexicographic order of the words (a word that begins
//    another sorts first because its next digit is the 0 padding), so
//    tie-breaking needs no string comparison. Packed keys live in a
//    custom open-addressing hash table over typed arrays; equality of
//    the full packed key is checked on every probe, so hash
//    collisions can only cost time, never merge two words.
//  - Words over 10 letters are rare in prose-like text and go to a
//    Map keyed by the word itself, which compares them in full.
//  - A large file whose first 64 KiB is mostly very long words takes
//    a different path: the runtime's own regex engine tokenises it
//    and a Map counts the words, which beats scanning megabytes of
//    letters byte by byte in JavaScript.
//
// The top ten of the packed/direct counts and the top ten of the long
// words are merged at the end; the overall top ten is always a subset
// of those two lists.

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const POW27 = [1, 27, 729, 19683, 531441, 14348907, 387420489,
  10460353203, 282429536481, 7625597484987, 205891132094649];

function decodePacked(key) {
  let word = '';
  for (let i = 9; i >= 0; i--) {
    const digit = Math.floor(key / POW27[i]) % 27;
    if (digit === 0) break;
    word += String.fromCharCode(96 + digit);
  }
  return word;
}

// Insert [count, word] into a best-ten list kept sorted by count
// descending, then word ascending.
function offerWord(best, count, word) {
  if (best.length < 10) {
    let p = best.length;
    best.push([count, word]);
    while (p > 0 && (best[p - 1][0] < count ||
        (best[p - 1][0] === count && best[p - 1][1] > word))) {
      best[p] = best[p - 1];
      p--;
    }
    best[p] = [count, word];
  } else if (count > best[9][0] ||
      (count === best[9][0] && word < best[9][1])) {
    let p = 9;
    while (p > 0 && (best[p - 1][0] < count ||
        (best[p - 1][0] === count && best[p - 1][1] > word))) {
      best[p] = best[p - 1];
      p--;
    }
    best[p] = [count, word];
  }
}

function solve(buf) {
  const n = buf.length;

  // Long-word path: sample the head of a large file; if its words
  // average over 24 letters, let the regex engine tokenise.
  if (n > 2000000) {
    const sample = buf.toString('latin1', 0, 65536).match(/[a-z]+/g);
    if (sample) {
      let letters = 0;
      for (let i = 0; i < sample.length; i++) letters += sample[i].length;
      if (letters / sample.length > 24) {
        const parts = buf.toString('latin1').match(/[a-z]+/g) || [];
        const counts = new Map();
        for (let i = 0; i < parts.length; i++) {
          const word = parts[i];
          counts.set(word, (counts.get(word) || 0) + 1);
        }
        const best = [];
        for (const [word, count] of counts) offerWord(best, count, word);
        return best.map(([count, word]) => word + ' ' + count).join('\n') +
          (best.length ? '\n' : '');
      }
    }
  }

  // Hash table for packed 4..10-letter words, sized from the input
  // length and grown if it ever fills past half.
  let size = 4096;
  while (size < 262144 && size * 4 < n) size <<= 1;
  let mask = size - 1;
  let keys = new Float64Array(size);
  let counts = new Int32Array(size);
  let occupied = new Int32Array((size >> 1) + 1);
  let distinct = 0;

  // Direct counts for 1..3-letter words, indexed by base-27 value.
  const directCounts = new Int32Array(19683);
  const directOccupied = new Int32Array(19683);
  let directDistinct = 0;

  const longCounts = new Map();

  let i = 0;
  while (i < n) {
    let c = buf[i];
    if (c < 97 || c > 122) { i++; continue; }
    const start = i;
    let key = 0;
    let len = 0;
    // buf[n] is undefined, which fails the letter test and ends a
    // word that runs to the end of the file.
    while (c >= 97 && c <= 122) {
      if (len < 10) key = key * 27 + (c - 96);
      len++;
      c = buf[++i];
    }
    if (len <= 3) {
      if (directCounts[key]++ === 0) directOccupied[directDistinct++] = key;
      continue;
    }
    if (len > 10) {
      const word = buf.toString('latin1', start, i);
      longCounts.set(word, (longCounts.get(word) || 0) + 1);
      continue;
    }
    key *= POW27[10 - len];
    // Mix both halves of the packed key (it exceeds 32 bits).
    let idx = Math.imul((key | 0) ^ ((key * 2.3283064365386963e-10) | 0),
      2654435761) & mask;
    while (true) {
      const existing = keys[idx];
      if (existing === key) { counts[idx]++; break; }
      if (existing === 0) {
        keys[idx] = key;
        counts[idx] = 1;
        occupied[distinct++] = idx;
        if (distinct * 2 > size && size < 1048576) {
          const oldKeys = keys, oldCounts = counts, oldOccupied = occupied;
          const oldDistinct = distinct;
          size <<= 1;
          mask = size - 1;
          keys = new Float64Array(size);
          counts = new Int32Array(size);
          occupied = new Int32Array((size >> 1) + 1);
          for (let j = 0; j < oldDistinct; j++) {
            const oldIdx = oldOccupied[j];
            const k = oldKeys[oldIdx];
            let slot = Math.imul((k | 0) ^ ((k * 2.3283064365386963e-10) | 0),
              2654435761) & mask;
            while (keys[slot] !== 0) slot = (slot + 1) & mask;
            keys[slot] = k;
            counts[slot] = oldCounts[oldIdx];
            occupied[j] = slot;
          }
        }
        break;
      }
      idx = (idx + 1) & mask;
    }
  }

  // Best ten packed/direct entries, kept sorted in typed arrays.
  // Packed-key order is lexicographic order, so ties compare keys.
  const bestCounts = new Int32Array(10);
  const bestKeys = new Float64Array(10);
  let bestN = 0;
  for (let j = 0; j < directDistinct; j++) {
    const idx = directOccupied[j];
    const count = directCounts[idx];
    const len = idx < 27 ? 1 : idx < 729 ? 2 : 3;
    const key = idx * POW27[10 - len];
    if (bestN < 10) {
      let p = bestN++;
      while (p > 0 && (bestCounts[p - 1] < count ||
          (bestCounts[p - 1] === count && bestKeys[p - 1] > key))) {
        bestCounts[p] = bestCounts[p - 1];
        bestKeys[p] = bestKeys[p - 1];
        p--;
      }
      bestCounts[p] = count;
      bestKeys[p] = key;
    } else if (count > bestCounts[9] ||
        (count === bestCounts[9] && key < bestKeys[9])) {
      let p = 9;
      while (p > 0 && (bestCounts[p - 1] < count ||
          (bestCounts[p - 1] === count && bestKeys[p - 1] > key))) {
        bestCounts[p] = bestCounts[p - 1];
        bestKeys[p] = bestKeys[p - 1];
        p--;
      }
      bestCounts[p] = count;
      bestKeys[p] = key;
    }
  }
  for (let j = 0; j < distinct; j++) {
    const idx = occupied[j];
    const count = counts[idx];
    const key = keys[idx];
    if (bestN < 10) {
      let p = bestN++;
      while (p > 0 && (bestCounts[p - 1] < count ||
          (bestCounts[p - 1] === count && bestKeys[p - 1] > key))) {
        bestCounts[p] = bestCounts[p - 1];
        bestKeys[p] = bestKeys[p - 1];
        p--;
      }
      bestCounts[p] = count;
      bestKeys[p] = key;
    } else if (count > bestCounts[9] ||
        (count === bestCounts[9] && key < bestKeys[9])) {
      let p = 9;
      while (p > 0 && (bestCounts[p - 1] < count ||
          (bestCounts[p - 1] === count && bestKeys[p - 1] > key))) {
        bestCounts[p] = bestCounts[p - 1];
        bestKeys[p] = bestKeys[p - 1];
        p--;
      }
      bestCounts[p] = count;
      bestKeys[p] = key;
    }
  }

  const bestLong = [];
  for (const [word, count] of longCounts) offerWord(bestLong, count, word);

  const all = [];
  for (let j = 0; j < bestN; j++) {
    all.push([bestCounts[j], decodePacked(bestKeys[j])]);
  }
  for (const entry of bestLong) all.push(entry);
  all.sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const top = all.slice(0, 10);
  return top.map(([count, word]) => word + ' ' + count).join('\n') +
    (top.length ? '\n' : '');
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const inputName = readdirSync(inputDir)[0];
const answer = solve(readFileSync(inputDir + '/' + inputName));
// The input is "<id>.in"; the answer goes to "<id>.out" beside it.
const outputName = inputName.endsWith('.in')
  ? inputName.slice(0, -3) + '.out'
  : inputName + '.out';
writeFileSync(outputDir + '/' + outputName, answer);
