import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addDays,
  clinicMonthOf,
  dayOfWeekOf,
  toWallTime,
  wallTimeSchema,
  wallTimeToInstant,
} from "../src/clinic-time";

test("una hora de pared de Lima es el instante cinco horas después en UTC", () => {
  const instant = wallTimeToInstant({ date: "2026-12-09", time: "09:30" });

  assert.equal(instant.toISOString(), "2026-12-09T14:30:00.000Z");
  assert.deepEqual(toWallTime(instant), { date: "2026-12-09", time: "09:30" });
});

test("las 23:30 de Lima del último día del mes siguen en ese mes, aunque en UTC ya sea el siguiente", () => {
  const instant = wallTimeToInstant({ date: "2026-12-31", time: "23:30" });

  assert.equal(instant.toISOString(), "2027-01-01T04:30:00.000Z");
  assert.equal(clinicMonthOf(instant), "2026-12");
});

test("la medianoche de Lima ya es el día siguiente", () => {
  assert.deepEqual(toWallTime(new Date("2027-01-01T05:00:00.000Z")), {
    date: "2027-01-01",
    time: "00:00",
  });
});

test("una hora de pared que no existe, o que no está en su única forma, no es válida", () => {
  for (const wall of [
    { date: "2026-02-30", time: "09:00" },
    { date: "2026-04-31", time: "09:00" },
    { date: "2026-03-02", time: "24:00" },
    { date: "2026-03-02", time: "9:00" },
    { date: "+002026-03-02", time: "09:00" },
  ]) {
    assert.equal(
      wallTimeSchema.safeParse(wall).success,
      false,
      JSON.stringify(wall),
    );
  }
  assert.equal(
    wallTimeSchema.safeParse({ date: "2026-03-02", time: "09:00" }).success,
    true,
  );
});

test("sumar días cruza el fin de mes y de año", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-03-01", -1), "2027-02-28");
});

test("el día de la semana va de 0 (domingo) a 6 (sábado)", () => {
  assert.equal(dayOfWeekOf("2026-12-13"), 0);
  assert.equal(dayOfWeekOf("2026-12-14"), 1);
  assert.equal(dayOfWeekOf("2026-12-19"), 6);
});
