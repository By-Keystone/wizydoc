/** Lo de la ficha en que se busca. */
export interface SearchablePatient {
  name: string;
  lastName: string;
  documentNumber: string;
  phone: string;
}

const NUMBER_SEPARATORS = /[\s.\-()+]/g;
const ONLY_DIGITS = /^\d+$/;
// Sólo las marcas que deja NFD sobre una letra: `\p{Diacritic}` borraría
// también un `^` o un `´` sueltos, y «^^» coincidiría con todas las fichas.
const DIACRITICS = /\p{M}/gu;

/** Sin tildes, diéresis ni mayúsculas: «Ñúñez» y «nunez» son lo mismo. */
const fold = (text: string) =>
  text.normalize("NFD").replace(DIACRITICS, "").toLowerCase();

const digitsOf = (text: string) => text.replace(/\D/g, "");

/**
 * Si la ficha coincide con el término, con las reglas del api de Railway. Un
 * término de sólo números busca esos dígitos en el teléfono o el documento;
 * si no, cada palabra tiene que estar en el nombre, el apellido o el
 * documento, y una palabra de sólo números también vale en el teléfono.
 */
export const matchesSearch = (
  patient: SearchablePatient,
  term: string,
): boolean => {
  const folded = fold(term);
  const asNumber = folded.replace(NUMBER_SEPARATORS, "");
  const phone = digitsOf(patient.phone);
  if (ONLY_DIGITS.test(asNumber)) {
    return (
      phone.includes(asNumber) || patient.documentNumber.includes(asNumber)
    );
  }
  const fields = [patient.name, patient.lastName, patient.documentNumber].map(
    fold,
  );
  // Un término de sólo marcas sueltas queda sin palabras: no coincide con nada.
  const words = [...new Set(folded.split(/\s+/))].filter(Boolean);
  if (words.length === 0) return false;
  return words.every((word) => {
    if (fields.some((field) => field.includes(word))) return true;
    const wordAsNumber = word.replace(NUMBER_SEPARATORS, "");
    return ONLY_DIGITS.test(wordAsNumber) && phone.includes(wordAsNumber);
  });
};
