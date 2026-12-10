/**
 * Los avisos al dueño al 80 % y al 100 % del tope del mes
 * (docs/spec/booking-cap-emails/spec.md).
 */
export type CapNoticeKind = "warning" | "reached";

/** Las reservas de un mes de Lima y para qué topes ya salió cada aviso. */
export interface MonthUsage {
  count: number;
  warningSentForCaps: number[];
  capReachedSentForCaps: number[];
}

const WARNING_PERCENT = 80;

/** El 80 % del tope, redondeado hacia arriba: 8 de 10, 120 de 150. */
export const capWarningThresholdOf = (cap: number): number =>
  Math.ceil((cap * WARNING_PERCENT) / 100);

/**
 * El aviso que toca después de una reserva, o `null`. «En o por encima» y no
 * «exactamente»: con reservas a la vez o un cambio de plan, el mes puede
 * saltarse el número justo. El del 100 % tapa al del 80 %.
 */
export const capNoticeFor = (
  usage: MonthUsage,
  cap: number,
): CapNoticeKind | null => {
  if (usage.count >= cap) {
    return usage.capReachedSentForCaps.includes(cap) ? null : "reached";
  }
  if (usage.count >= capWarningThresholdOf(cap)) {
    return usage.warningSentForCaps.includes(cap) ? null : "warning";
  }
  return null;
};

const MONTH_NAMES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

const monthIndexOf = (month: string): number => Number(month.slice(5, 7)) - 1;

/** «diciembre», de un mes `AAAA-MM`. */
export const monthNameOf = (month: string): string =>
  MONTH_NAMES[monthIndexOf(month)] ?? month;

/** «1 de enero»: cuando el link vuelve a recibir reservas. */
export const renewalDateOf = (month: string): string =>
  `1 de ${MONTH_NAMES[(monthIndexOf(month) + 1) % 12]}`;
