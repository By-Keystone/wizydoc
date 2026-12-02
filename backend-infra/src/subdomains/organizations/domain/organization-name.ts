// Dos nombres de organización son el mismo si coinciden sin importar
// mayúsculas, tildes ni espacios de más (docs/spec/workspace-selection/spec.md):
// «Clínica  Larco» y «clinica larco» chocan. Se guarda como lo escribió; esto
// sólo arma la clave que impide repetirlo.
const DIACRITICS = /\p{Diacritic}/gu;
const WHITESPACE = /\s+/g;

export const normalizeOrganizationName = (name: string): string =>
  name
    .normalize("NFD")
    .replace(DIACRITICS, "")
    .normalize("NFC")
    .toLocaleLowerCase("es-PE")
    .replace(WHITESPACE, " ")
    .trim();
