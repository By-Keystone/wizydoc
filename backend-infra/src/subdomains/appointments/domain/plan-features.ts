import type { AccountPlan } from "./monthly-cap";

// Las métricas por sede, desde Clínica (PRODUCT.md, «Planes»).
const CLINIC_METRICS_PLANS: readonly AccountPlan[] = ["CLINICA", "RED"];

// La autogestión por link, desde Consultorio. Al bajar a Gratis los links ya
// enviados dejan de servir: se mira en cada pedido (PRODUCT.md, «Planes»).
const SELF_MANAGEMENT_PLANS: readonly AccountPlan[] = [
  "CONSULTORIO",
  "CLINICA",
  "RED",
];

export const includesSelfManagement = (plan: AccountPlan): boolean =>
  SELF_MANAGEMENT_PLANS.includes(plan);

export const includesClinicMetrics = (plan: AccountPlan): boolean =>
  CLINIC_METRICS_PLANS.includes(plan);

// La ficha del paciente, desde Consultorio. Al bajar a Gratis deja de verse,
// también en solo lectura: se mira en cada pedido (PRODUCT.md, «Planes»).
const PATIENT_RECORD_PLANS: readonly AccountPlan[] = [
  "CONSULTORIO",
  "CLINICA",
  "RED",
];

export const includesPatientRecord = (plan: AccountPlan): boolean =>
  PATIENT_RECORD_PLANS.includes(plan);
