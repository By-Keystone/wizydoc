export type DoctorTreatment = "DR" | "DRA";

const TREATMENT_LABELS: Record<DoctorTreatment, string> = {
  DR: "Dr.",
  DRA: "Dra.",
};

/**
 * El nombre que ve el paciente. El tratamiento nunca se deduce del nombre:
 * uno equivocado lo ve el paciente.
 */
export const doctorDisplayName = ({
  givenName,
  familyName,
  treatment,
}: {
  givenName: string;
  familyName: string;
  treatment: DoctorTreatment | null;
}): string => {
  const fullName = `${givenName} ${familyName}`;
  return treatment ? `${TREATMENT_LABELS[treatment]} ${fullName}` : fullName;
};
