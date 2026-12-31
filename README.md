# Words That Sound Like

A simple lookup tool for words that sound (phonetically) like a given word. Voice search (to IPA) is also available for English US/UK; upon clicking the 'download mic' button, the model is downloaded and a small speech model runs entirely in your browser.

## Similarity scores

Scoring uses a feature-weighted edit distance between IPA transcriptions, adapted from distance calculators in [NLTK ALINE](https://www.nltk.org/api/nltk.metrics.aline.html) and [PanPhon's feature system](https://github.com/dmort27/panphon#feature-systems-panphon-and-phoible), ported to TypeScript:

- Each phone is described by articulatory features (place, manner, voicing,
  nasality, laterality; vowel height, backness, rounding, tenseness, rhoticity,
  diphthong offglide). Substitution cost is the weighted feature difference.
- Suprasegmental and secondary distinctions (stress, tone, length, diacritics)
  get a small fixed penalty, and a category left unmarked in the query is
  treated as unspecified rather than mismatched.
- A schwa can stand in for any unstressed vowel.
- The displayed percentage is empirically calibrated for the first 1,000
  results users actually see. Measured over 226 sampled `en_US` queries x their
  first 1,000 matches (226k pairs), raw scores have percentiles p1=62, p5=66,
  p25=73, p50=78, p75=83, p95=89, p99=94 (bottom 58). The displayed scale maps
  through that observed distribution so the first 1,000 results spread across
  0-100 instead of bunching up: raw 58 -> 1%, 70 -> 15%, 78 -> 55%, 83 -> 78%,
  89 -> 89%, 95 -> 95%, 100 -> 100%, with raw <= 57 shown as 0%. Above the
  floor the mapping is strictly increasing, so ordering still follows the raw
  phonetic score.
- Ranking is purely phonetic: rare and common words compete on sound alone and
  ties break alphabetically. Results are grouped by similarity band (identical,
  very close, close, looser) and revealed progressively. Only the first 1,000
  matches are rendered.
- Searching is optimized for the first 1000 matches, after that fuzzy heuristic scores are provided.

The tokenizer handles IPA as found in
[ipa-dict](https://github.com/open-dict-data/ipa-dict) across languages:
stress and tone marks, contrastive length (including the ASCII `:` used for
it in the Cantonese and Isan files), tie bars, combining diacritics, and
affricate/diphthong digraphs. Common input variants are also normalized:
ASCII/curly stress and length marks, IPA lookalikes and affricate ligatures,
superscript nasals, rhotic hooks, bracket/quote delimiters, and invisible or
Unicode whitespace.

*Developer note: I'm primarily coming at this from a CS and NLP background and don't have any formal training in linguistics; I've tried my hand here at implementing my own similarity metric based on the dataset and use case, but any errors are my own and feedback is always welcome at `wtsl-feedback [@] jsliu.dev`. :)*

## Running locally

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

## Data source

Pronunciation data and wordlists from [open-dict-data/ipa-dict](https://github.com/open-dict-data/ipa-dict). 
