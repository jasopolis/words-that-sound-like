export type DictionaryEntry = {
  word: string;
  ipas: string[];
};

export function splitIpaVariants(ipaField: string): string[] {
  // Raw data can contain multiple pronunciations like:
  //   /tɝˈeɪsə/, /tɝˈisə/
  // Commas only separate variants outside /.../ or [...]; inside a
  // transcription a comma is an ASCII secondary-stress mark.
  const variants: string[] = [];
  let inside = false;
  let start = 0;
  for (let i = 0; i < ipaField.length; i++) {
    const c = ipaField[i];
    if (c === "/") inside = !inside;
    else if (c === "[") inside = true;
    else if (c === "]") inside = false;
    else if (c === "," && !inside) {
      variants.push(ipaField.slice(start, i).trim());
      start = i + 1;
    }
  }
  variants.push(ipaField.slice(start).trim());
  return variants.filter(Boolean);
}

export function parseDictionaryLine(line: string): DictionaryEntry | null {
  const tabIndex = line.indexOf("\t");
  if (tabIndex === -1) return null;

  const word = line.slice(0, tabIndex).trim();
  const ipaField = line.slice(tabIndex + 1).trim();
  const ipas = splitIpaVariants(ipaField);

  if (!word || ipas.length === 0) return null;
  return { word, ipas };
}
