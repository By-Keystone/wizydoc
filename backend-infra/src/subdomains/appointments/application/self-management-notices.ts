import { errorName } from "../../../errors";

/** Un aviso que no sale porque falta un dato; se registra cuál, sin datos. */
export class NoticeSkipped extends Error {
  override readonly name = "NoticeSkipped";

  constructor(readonly missing: string) {
    super(missing);
  }
}

/**
 * Manda cada aviso por su lado: si falla uno, los demás igual salen. La cita
 * ya cambió, así que un error aquí no cambia la respuesta; sólo se registra
 * cuál aviso falló y el nombre del error, sin el token ni datos del paciente.
 */
export const sendNotices = async (
  route: string,
  appointmentId: string,
  notices: readonly (readonly [string, () => Promise<void>])[],
): Promise<void> => {
  const deliveries = await Promise.allSettled(
    notices.map(([, send]) => send()),
  );
  deliveries.forEach((delivery, index) => {
    if (delivery.status === "fulfilled") return;
    const reason = delivery.reason;
    console.error(
      `[${route}] ${reason instanceof NoticeSkipped ? "sin aviso" : "falló el aviso"}:`,
      notices[index][0],
      reason instanceof NoticeSkipped ? reason.missing : errorName(reason),
      { appointmentId },
    );
  });
};
