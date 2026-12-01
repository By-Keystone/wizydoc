import { z } from "zod";

interface TrimmedTextRules {
  maxLength: number;
  missing: string;
  tooLong: string;
}

// Un texto que escribe una persona: se recorta antes de medirlo, así «   » cuenta
// como vacío y no como tres caracteres.
export const trimmedTextSchema = ({
  maxLength,
  missing,
  tooLong,
}: TrimmedTextRules) =>
  z
    .string({ error: missing })
    .trim()
    .min(1, { error: missing })
    .max(maxLength, { error: tooLong });
