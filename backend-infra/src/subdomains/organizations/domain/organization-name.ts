// Dos nombres de organización son el mismo si coinciden sin importar
// mayúsculas, tildes ni espacios de más (docs/spec/workspace-selection/spec.md):
// «Clínica  Larco» y «clinica larco» chocan. Se guarda como lo escribió; esto
// sólo arma la clave que impide repetirlo.
//
// Se quitan sólo las marcas que se combinan con una letra (tildes, diéresis),
// y no la de la ñ: «Peña» y «Pena» son nombres distintos en español.
const COMBINING_MARK = /\p{Mn}/gu;
const COMBINING_TILDE = "\u0303";
const N_LETTER = /[nN]/;
const WHITESPACE = /\s+/g;

export const normalizeOrganizationName = (name: string): string =>
  name
    .normalize("NFD")
    .replace(COMBINING_MARK, (mark, offset: number, text: string) =>
      mark === COMBINING_TILDE && N_LETTER.test(text[offset - 1] ?? "")
        ? mark
        : "",
    )
    .normalize("NFC")
    .toLocaleLowerCase("es-PE")
    .replace(WHITESPACE, " ")
    .trim();
