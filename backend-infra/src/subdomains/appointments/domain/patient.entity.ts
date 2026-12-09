import { type ULID, ulid } from "ulid";
import z from "zod";

export const DOCUMENT_TYPES = ["DNI", "CE", "PASSPORT"] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

// Como el api de Railway: el número va en la clave del documento.
const MAX_DOCUMENT_NUMBER_LENGTH = 20;
const INVALID_DOCUMENT_NUMBER = "El número de documento no es válido";

/**
 * El número de documento como identifica a la ficha: sin espacios, puntos ni
 * guiones y en mayúsculas, como el api de Railway. Así «12.345.678» y
 * «12345678» son la misma ficha.
 */
export const documentNumberSchema = z
  .string({ error: INVALID_DOCUMENT_NUMBER })
  .overwrite((text) => text.replace(/[\s.-]/g, "").toUpperCase())
  .min(1, { error: INVALID_DOCUMENT_NUMBER })
  .max(MAX_DOCUMENT_NUMBER_LENGTH, { error: INVALID_DOCUMENT_NUMBER })
  .brand<"DocumentNumber">();
export type DocumentNumber = z.output<typeof documentNumberSchema>;

export interface PatientDocument {
  type: DocumentType;
  number: DocumentNumber;
}

/** Lo que el portal pide al paciente. El resto de la ficha va en su spec. */
export interface PatientData {
  name: string;
  lastName: string;
  document: PatientDocument;
  phone: string;
  email: string;
  /** `AAAA-MM-DD`. */
  birthDate: string;
}

/** La ficha: una por cuenta y documento. */
export interface Patient extends PatientData {
  id: ULID;
  accountId: ULID;
  createdAt: Date;
}

export const createPatient = (
  accountId: ULID,
  data: PatientData,
  now: Date,
): Patient => ({
  id: ulid(now.getTime()),
  accountId,
  createdAt: now,
  ...data,
});
