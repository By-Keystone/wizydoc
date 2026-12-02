// El tratamiento del médico, igual en «Mi perfil» y en «Tus datos».
export const TREATMENT_OPTIONS = [
  { label: "Sin tratamiento", value: "" },
  { label: "Dr.", value: "DR" },
  { label: "Dra.", value: "DRA" },
];

const TREATMENT_LABELS: Record<string, string> = { DR: "Dr.", DRA: "Dra." };

/** Cómo ven los pacientes al médico al reservar: «Dra. Ana Pérez». */
export function displayName(
  treatment: string,
  name: string,
  lastName: string,
): string {
  const fullName = [name.trim(), lastName.trim()].filter(Boolean).join(" ");
  const label = TREATMENT_LABELS[treatment];
  return label ? `${label} ${fullName}` : fullName;
}
