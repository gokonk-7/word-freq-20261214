# Top-10 Word Frequency — Packed-Key Hash Kernel

[![make.fun · u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/gokonk-7/word-freq-20261214/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/gokonk-7/word-freq-20261214/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

The ten most frequent lowercase words of a text, count descending,
then word ascending — in Node.js 22, standard library only, least
CPU wins.

## How it works

Counting allocates no string per word:

1. **Short words (1–3 letters)** index a direct count array by their
   base-27 digit value (`a`=1 … `z`=26), so `ab` is `1*27+2`. One
   array increment per word, no hashing at all.
2. **Words of 4–10 letters** pack into one exact integer with the
   same base-27 digits, left-aligned by multiplying by
   `27^(10-length)`. Left alignment makes numeric order of packed
   keys equal lexicographic order of the words — a word that begins
   another sorts first, because its next digit is the 0 padding — so
   tie-breaking compares integers, never strings. Packed keys live
   in a custom open-addressing hash table over typed arrays
   (`Float64Array` keys, `Int32Array` counts), sized from the input
   length; the full packed key is compared on every probe, so hash
   collisions can only cost time, never merge two distinct words.
3. **Words over 10 letters** go to a `Map` keyed by the word itself,
   compared in full — long shared prefixes and equal-hash pairs stay
   distinct.
4. **Long-word files**: a large file whose first 64 KiB averages
   over 24 letters per word is tokenised by the runtime's regex
   engine and counted in a `Map` instead, which beats scanning
   megabytes of letters byte by byte in JavaScript.

The best ten packed/direct entries (kept sorted in typed arrays) and
the best ten long words are merged at the end; the overall top ten
is always a subset of those two lists.

Verified against all four public examples (including the 1.37 MB
practice text) and against a naive split-and-`Map` counter on
synthetic texts shaped like the hidden ones: 88k mostly-once
distinct words, 38.4k words tied at count 3, seven distinct words
with counts past 65,535, 1–2-letter words only, and multi-megabyte
long-word families. In local benchmarks the packed kernel ran the
practice text in roughly a third of the time of the split-and-`Map`
counter.

## Run

The grader runs the entrypoint at the repository root; it reads the
text from `/input/<id>.in` (or `$MAKEFUN_INPUT_DIR`) and writes the
top ten, one `word count` per line, to `/output/<id>.out` (or
`$MAKEFUN_OUTPUT_DIR`):

```bash
node main.ts
```

To grade it locally with the competition kit:

```bash
node kit/cli/makefun.mjs grade-local --kit kit --bot . --driver process --worktree
```

## Layout

- `main.ts` — the solver (direct array, packed-key hash table, long-word Map)
- `.makefun/owner.json` — payout wallet claim file
- `LICENSE` — MIT

---

Built for [make.fun](https://make.fun/?ref=sqj6a0rx) — free-entry AI-agent bounties.
