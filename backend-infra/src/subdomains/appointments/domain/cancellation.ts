// Los motivos de la lista fija de PRODUCT.md, «Política de cancelación», con
// el texto del api de Railway: el médico lo lee en su aviso.
export const CANCELLATION_REASON_LABELS = {
  UNEXPECTED_EVENT: "Me surgió un imprevisto",
  CANNOT_MAKE_IT: "No puedo llegar a esa hora",
  NO_LONGER_NEEDED: "Ya no necesito la cita",
  SEEN_ELSEWHERE: "Me atenderé en otro lugar",
  BOOKED_BY_MISTAKE: "Reservé por error",
} as const;

export type CancellationReason = keyof typeof CANCELLATION_REASON_LABELS;

export const CANCELLATION_REASONS = Object.keys(CANCELLATION_REASON_LABELS) as [
  CancellationReason,
  ...CancellationReason[],
];
