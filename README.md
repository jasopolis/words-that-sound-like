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
- The displayed percentage is calibrated to chance level: 0% means "sounds
  unrelated" and 100% means identical. (The raw distance ratio puts an
  unrelated word around 40%, which compressed useful matches into a narrow
  84-100 band.) Ranking uses the raw score, so calibration only stretches
  the scale.
- Ranking is purely phonetic: rare and common words compete on sound alone and
  ties break alphabetically. Results are grouped by similarity band (identical,
  very close, close, looser) and revealed progressively. Only the first 1,000
  matches are rendered; totals at that cutoff are lower bounds (`1000+`, with
  a per-band `N+` where the cutoff falls).
- Searching is optimized for that display cutoff: the first 1,000 results keep
  exact scores and ordering, while candidates that cannot enter the cutoff are
  abandoned early by the cutoff-aware edit distance and fall back to a cheap
  fuzzy score past the first 1,000. The results feed also mounts rows lazily in
  viewport-sized chunks (smaller chunks on mobile) so Show all never dumps
  thousands of nodes into the DOM at once.

The tokenizer handles IPA as found in
[ipa-dict](https://github.com/open-dict-data/ipa-dict) across languages:
stress and tone marks, contrastive length (including the ASCII `:` used for
it in the Cantonese and Isan files), tie bars, combining diacritics, and
affricate/diphthong digraphs.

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
