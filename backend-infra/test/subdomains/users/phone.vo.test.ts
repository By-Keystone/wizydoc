import assert from "node:assert/strict";
import { test } from "node:test";
import { phoneSchema } from "../../../src/subdomains/users/domain/value-objects/phone.vo";

const MISSING_PHONE = "Escribe tu celular.";
const NOT_SOUTH_AMERICA = "Por ahora sólo aceptamos números de Sudamérica.";
const INVALID_PHONE = "Revisa el número: no es válido para ese país.";

const messageOf = (raw: unknown) =>
  phoneSchema.safeParse(raw).error?.issues[0]?.message;

test("un celular de cada uno de los diez países, con + y su código, se guarda en formato internacional", () => {
  const expectations: Record<string, string> = {
    "+51 987 654 321": "+51987654321", // Perú
    "+54 9 11 2345-6789": "+5491123456789", // Argentina
    "+591 71234567": "+59171234567", // Bolivia
    "+55 (11) 91234-5678": "+5511912345678", // Brasil
    "+56 9 6123 4567": "+56961234567", // Chile
    "+57 300 123 4567": "+573001234567", // Colombia
    "+593 99 123 4567": "+593991234567", // Ecuador
    "+595 981 123456": "+595981123456", // Paraguay
    "+598 94 231 234": "+59894231234", // Uruguay
    "+58 412 1234567": "+584121234567", // Venezuela
  };

  for (const [raw, expected] of Object.entries(expectations)) {
    assert.equal(phoneSchema.parse(raw), expected, raw);
  }
});

test("un número de Perú sin +, celular o fijo, se guarda con +51, como antes", () => {
  const expectations: Record<string, string> = {
    "987654321": "+51987654321",
    "51987654321": "+51987654321",
    "(01) 456-7890": "+5114567890",
    "044 123456": "+5144123456",
  };

  for (const [raw, expected] of Object.entries(expectations)) {
    assert.equal(phoneSchema.parse(raw), expected, raw);
  }
});

test("un número de un país que no está en la lista responde Por ahora sólo aceptamos números de Sudamérica.", () => {
  for (const raw of [
    "+1 202 555 0100",
    "+52 55 1234 5678",
    "+34 612 345 678",
  ]) {
    assert.equal(messageOf(raw), NOT_SOUTH_AMERICA, raw);
  }
});

test("un número con el largo equivocado para su país, o con letras, responde Revisa el número: no es válido para ese país.", () => {
  for (const raw of ["12345", "+57 300 123", "+56 9 6123 45678", "abc"]) {
    assert.equal(messageOf(raw), INVALID_PHONE, raw);
  }
});

test("un celular vacío responde Escribe tu celular.", () => {
  for (const raw of [undefined, null, 987654321, "", "   "]) {
    assert.equal(messageOf(raw), MISSING_PHONE);
  }
});
