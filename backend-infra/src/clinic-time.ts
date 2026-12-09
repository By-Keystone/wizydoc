import z from "zod";

// La hora de pared de las sedes. Los horarios y los bloques que reserva el
// paciente están en la hora de la sede, y el mes del tope es el de Lima: nunca
// la zona del servidor (AGENTS.md de la raíz, «Fechas»). Hoy toda sede está
// en Perú.

export const CLINIC_TIME_ZONE = "America/Lima";

export interface WallTime {
  /** `AAAA-MM-DD`. */
  date: string;
  /** `HH:mm`, de `00:00` a `23:59`. */
  time: string;
}

const wallTimeFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: CLINIC_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** El instante en la hora de pared de la sede. */
export const toWallTime = (instant: Date): WallTime => {
  const parts = Object.fromEntries(
    wallTimeFormat
      .formatToParts(instant)
      .map(({ type, value }) => [type, value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
};

const asUtcMillis = ({ date, time }: WallTime): number =>
  Date.parse(`${date}T${time}:00Z`);

/**
 * El instante de una hora de pared de la sede. Se mide la diferencia con UTC
 * en ese momento, en vez de fijar -05:00, para no depender de que Perú no
 * tenga horario de verano.
 */
export const wallTimeToInstant = (wall: WallTime): Date => {
  const guess = asUtcMillis(wall);
  const offset = asUtcMillis(toWallTime(new Date(guess))) - guess;
  return new Date(guess - offset);
};

/** El mes calendario de Lima de un instante: `AAAA-MM`. */
export const clinicMonthOf = (instant: Date): string =>
  toWallTime(instant).date.slice(0, 7);

/**
 * Una hora de pared que existe y está escrita en su única forma: sin esto,
 * «30 de febrero» se correría al 2 de marzo y una misma hora tendría dos
 * claves de horario tomado.
 */
export const wallTimeSchema = z
  .object({
    date: z.iso.date(),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  })
  .refine(
    (wall) => {
      const back = toWallTime(wallTimeToInstant(wall));
      return back.date === wall.date && back.time === wall.time;
    },
    // Con la forma ya inválida no hay instante que comparar.
    { when: ({ issues }) => issues.length === 0 },
  );

/** Un día de calendario (`AAAA-MM-DD`) más o menos `days` días. */
export const addDays = (date: string, days: number): string => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10);
};

/** El día de la semana de una fecha, de 0 (domingo) a 6 (sábado). */
export const dayOfWeekOf = (date: string): number =>
  new Date(`${date}T00:00:00Z`).getUTCDay();

const longDateTimeFormat = new Intl.DateTimeFormat("es-PE", {
  timeZone: CLINIC_TIME_ZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** Para el paciente: «martes, 15 de diciembre de 2026, 9:00 a. m.». */
export const formatClinicDateTime = (instant: Date): string =>
  longDateTimeFormat.format(instant);
