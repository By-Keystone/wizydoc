export const PLAN_VALUES = ["FREE", "CONSULTORIO", "CLINICA", "RED"] as const;

export type Plan = (typeof PLAN_VALUES)[number];

interface PlanOption {
  value: Plan;
  /** «Tu plan» del onboarding: nombre, precio y límites, de `PRODUCT.md` («Planes»). */
  name: string;
  price: string;
  limits: string;
  /** `null` cuando el plan no se cobra en el onboarding: Gratis no cuesta y Red se negocia aparte. */
  amountCents: number | null;
}

export const PLAN_OPTIONS: PlanOption[] = [
  // Los planes limitan citas al mes y sedes, nunca médicos (docs/PRODUCT.md, «Planes»).
  {
    value: "FREE",
    name: "Gratis",
    price: "S/ 0",
    limits: "10 citas al mes · 1 sede",
    amountCents: null,
  },
  {
    value: "CONSULTORIO",
    name: "Consultorio",
    price: "S/ 79 al mes",
    limits: "150 citas al mes · 1 sede",
    amountCents: 7900,
  },
  {
    value: "CLINICA",
    name: "Clínica",
    price: "S/ 199 al mes",
    limits: "600 citas al mes · 3 sedes",
    amountCents: 19900,
  },
  {
    value: "RED",
    name: "Red",
    price: "A medida",
    limits: "Citas y sedes a medida",
    amountCents: null,
  },
];

export function planAmountCents(plan: Plan): number | null {
  return (
    PLAN_OPTIONS.find((option) => option.value === plan)?.amountCents ?? null
  );
}
