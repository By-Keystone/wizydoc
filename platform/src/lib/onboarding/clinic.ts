import z from "zod";

// Las mismas reglas y los mismos mensajes que `POST /api/organizations`
// (backend-infra: create-organization.usecase.ts). Si cambian allá, se
// cambian aquí: así el error sale bajo su campo sin esperar al backend.
const MAX_NAME_LENGTH = 100;
const MAX_ADDRESS_LENGTH = 200;
const MAX_SPECIALTY_LENGTH = 100;

const requiredText = (maxLength: number, missing: string, tooLong: string) =>
  z
    .string({ error: missing })
    .trim()
    .min(1, { error: missing })
    .max(maxLength, { error: tooLong });

export const clinicSchema = z.object({
  name: requiredText(
    MAX_NAME_LENGTH,
    "Escribe el nombre de tu consultorio.",
    "El nombre del consultorio no puede tener más de 100 caracteres.",
  ),
  address: requiredText(
    MAX_ADDRESS_LENGTH,
    "Escribe la dirección de tu consultorio.",
    "La dirección no puede tener más de 200 caracteres.",
  ),
  // Se elige de la lista fija (docs/features/especialidades-serverless,
  // D-1); que sea de la lista lo revisa backend-infra.
  specialty: requiredText(
    MAX_SPECIALTY_LENGTH,
    "Elige tu especialidad.",
    "La especialidad no puede tener más de 100 caracteres.",
  ),
});

export type ClinicInput = z.output<typeof clinicSchema>;
export type ClinicFields = z.input<typeof clinicSchema>;

const NAME_PREFIX_BY_TREATMENT: Record<string, string> = {
  DRA: "Consultorio de la Dra.",
  DR: "Consultorio del Dr.",
};

/**
 * El nombre sugerido para el consultorio (D-13 del plan): «Consultorio de la
 * Dra. Ana Pérez». Vacío si pasa del largo máximo, para que se vea el
 * placeholder en vez de un nombre cortado.
 */
export function suggestedClinicName(
  treatment: string | null,
  name: string,
  lastName: string,
): string {
  const fullName = [name.trim(), lastName.trim()].filter(Boolean).join(" ");
  if (!fullName) return "";
  const prefix = NAME_PREFIX_BY_TREATMENT[treatment ?? ""] ?? "Consultorio de";
  const suggestion = `${prefix} ${fullName}`;
  return suggestion.length > MAX_NAME_LENGTH ? "" : suggestion;
}
