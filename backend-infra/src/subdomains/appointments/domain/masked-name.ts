const VISIBLE_CHARACTERS = 2;

/**
 * El nombre como sale en el correo: cada palabra con sus dos primeras letras
 * y el resto en asteriscos («Lu*** To****»). El nombre lo escribe un anónimo
 * y el correo sale a la dirección que él elige: así no sirve para mandar un
 * texto o un link desde WizyDoc (docs/spec/booking-reserve/spec.md).
 */
export const maskName = (fullName: string): string =>
  fullName
    .split(" ")
    .map((word) => {
      const characters = [...word];
      return (
        characters.slice(0, VISIBLE_CHARACTERS).join("") +
        "*".repeat(Math.max(characters.length - VISIBLE_CHARACTERS, 0))
      );
    })
    .join(" ");
