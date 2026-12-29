# Words That Sound Like

A simple lookup tool for words that sound (phonetically) like a given word. For the English dictionaries you can also press the microphone button and speak a word — a small speech model runs entirely in your browser (downloaded on first use).

## Similarity scores

Scoring uses a feature-weighted edit distance between IPA transcriptions, in
the spirit of ALINE (Kondrak 2002) and PanPhon:

- Each phone is described by articulatory features (place, manner, voicing,
  nasality, laterality; vowel height, backness, rounding, tenseness, rhoticity,
  diphthong offglide). Substitution cost is the weighted feature difference.
- Suprasegmental and secondary distinctions (stress, tone, length, diacritics)
  get a small fixed penalty, and a category left unmarked in the query is
  treated as unspecified rather than mismatched.
- A schwa can stand in for any unstressed vowel.
- Ranking is purely phonetic: rare and common words compete on sound alone and
  ties break alphabetically. Results are grouped by similarity band (identical,
  very close, close, looser) and revealed progressively. Only the first 1,000
  matches are rendered; totals at that cutoff are lower bounds (`1000+`, with
  a per-band `N+` where the cutoff falls).

The tokenizer handles IPA as found in
[ipa-dict](https://github.com/open-dict-data/ipa-dict) across languages:
stress and tone marks, contrastive length (including the ASCII `:` used for
it in the Cantonese and Isan files), tie bars, combining diacritics, and
affricate/diphthong digraphs.

## Getting Started

```bash
npm install
```

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

```bash
npm run build
```

## Data Source

Pronunciation data and wordlists from [open-dict-data/ipa-dict](https://github.com/open-dict-data/ipa-dict).
