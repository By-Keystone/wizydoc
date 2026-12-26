import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPatientMetrics } from "../../../src/subdomains/appointments/domain/patient-metrics";
import { matchesSearch } from "../../../src/subdomains/appointments/domain/patient-search";
import { includesPatientRecord } from "../../../src/subdomains/appointments/domain/plan-features";

const lucia = {
  name: "Lucía",
  lastName: "Ñúñez",
  documentNumber: "12345678",
  phone: "+51 987-654-321",
};

test("la búsqueda ignora tildes y mayúsculas, y cada palabra tiene que estar en el nombre, el apellido o el documento", () => {
  assert.equal(matchesSearch(lucia, "LUCIA nunez"), true);
  assert.equal(matchesSearch(lucia, "lucia rojas"), false);
  assert.equal(matchesSearch(lucia, "1234 lucia"), true);
});

test("un término de sólo números busca los dígitos del teléfono o del documento, sin separadores", () => {
  assert.equal(matchesSearch(lucia, "987 654"), true);
  assert.equal(matchesSearch(lucia, "(987)-654"), true);
  assert.equal(matchesSearch(lucia, "345678"), true);
  assert.equal(matchesSearch(lucia, "111"), false);
});

test("una palabra de sólo números junto a otras también vale en el teléfono", () => {
  assert.equal(matchesSearch(lucia, "nunez 321"), true);
});

test("signos o marcas sueltas no coinciden con todas las fichas", () => {
  assert.equal(matchesSearch(lucia, "^^"), false);
  assert.equal(matchesSearch(lucia, "\u0301\u0301"), false);
});

test("las métricas cuentan todas las citas, sólo las atendidas como visitas, y la próxima pendiente que no empezó", () => {
  const now = new Date("2026-12-20T15:00:00.000Z");
  const metrics = buildPatientMetrics(
    [
      {
        status: "COMPLETED",
        scheduledAt: new Date("2026-11-02T14:00:00.000Z"),
      },
      {
        status: "COMPLETED",
        scheduledAt: new Date("2026-10-02T14:00:00.000Z"),
      },
      { status: "NO_SHOW", scheduledAt: new Date("2026-12-01T14:00:00.000Z") },
      {
        status: "CANCELLED",
        scheduledAt: new Date("2026-12-22T14:00:00.000Z"),
      },
      { status: "PENDING", scheduledAt: new Date("2026-12-28T15:00:00.000Z") },
      {
        status: "CONFIRMED",
        scheduledAt: new Date("2026-12-24T15:00:00.000Z"),
      },
      // Ya pasó: no es la próxima.
      { status: "PENDING", scheduledAt: new Date("2026-12-19T15:00:00.000Z") },
    ],
    now,
  );

  assert.deepEqual(metrics, {
    totalAppointments: 7,
    completedCount: 2,
    noShowCount: 1,
    firstVisitAt: new Date("2026-10-02T14:00:00.000Z"),
    lastVisitAt: new Date("2026-11-02T14:00:00.000Z"),
    nextAppointmentAt: new Date("2026-12-24T15:00:00.000Z"),
  });
});

test("la ficha del paciente es de Consultorio, Clínica y Red, no de Gratis", () => {
  assert.deepEqual(
    (["FREE", "CONSULTORIO", "CLINICA", "RED"] as const).map(
      includesPatientRecord,
    ),
    [false, true, true, true],
  );
});
