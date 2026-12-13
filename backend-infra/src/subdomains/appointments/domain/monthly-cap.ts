// Los planes de la cuenta, como los escribe `accounts`.
export type AccountPlan = "FREE" | "CONSULTORIO" | "CLINICA" | "RED";

// Citas al mes de cada plan (PRODUCT.md, «Planes»). `null`: sin tope.
const MONTHLY_CAPS: Record<AccountPlan, number | null> = {
  FREE: 10,
  CONSULTORIO: 150,
  CLINICA: 600,
  RED: null,
};

export const monthlyCapOf = (plan: AccountPlan): number | null =>
  MONTHLY_CAPS[plan];

// Cómo se llama cada plan en los correos (PRODUCT.md, «Planes»).
export const PLAN_NAMES: Record<AccountPlan, string> = {
  FREE: "Gratis",
  CONSULTORIO: "Consultorio",
  CLINICA: "Clínica",
  RED: "Red",
};

// El plan que se ofrece al acercarse al tope. Red no tiene siguiente.
export const NEXT_PLAN: Record<AccountPlan, AccountPlan | null> = {
  FREE: "CONSULTORIO",
  CONSULTORIO: "CLINICA",
  CLINICA: "RED",
  RED: null,
};

/** El 1 del mes siguiente, `AAAA-MM-DD`: cuando vuelve a contar desde cero. */
export const renewalDayOf = (month: string): string => {
  const [year, monthNumber] = month.split("-").map(Number);
  return monthNumber === 12
    ? `${year + 1}-01-01`
    : `${year}-${String(monthNumber + 1).padStart(2, "0")}-01`;
};
