// Bridge between the recognizer's output and the app's search input.
//
// The model emits raw Gruut-style en-us IPA with stress marks (e.g.
// "wˈɑtɚ") and no delimiters. The app's search detects IPA input via a
// leading slash/bracket, and normalizeIPA() strips delimiters and stress
// marks, so wrapping the transcription in slashes makes the whole pipeline
// (splitIpaVariants → calculateSimilarity) work unchanged.

export const TRANSCRIBABLE_LANGUAGES = new Set(["en_US", "en_UK"]);

/** The model is English-only (fine-tuned on LibriSpeech with en-us G2P). */
export function isTranscribeSupported(language: string): boolean {
  return TRANSCRIBABLE_LANGUAGES.has(language);
}

/**
 * Turn a raw IPA transcription into a search query, or null when the model
 * produced no speech (e.g. a silent or too-short clip).
 */
export function transcriptionToQuery(ipa: string): string | null {
  const trimmed = ipa.trim();
  if (!trimmed) return null;
  return `/${trimmed}/`;
}
