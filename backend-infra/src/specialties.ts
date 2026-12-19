import { z } from "zod";

/**
 * Las especialidades que elige un médico: una lista fija de WizyDoc, no un
 * catálogo por organización ni texto libre, para que buscar por especialidad
 * funcione en todas las cuentas (docs/spec/doctor-specialties/spec.md). Son
 * las de la nomenclatura de CONAREME, más «Medicina general». Agregar una es
 * cambiar esta lista.
 */
export const SPECIALTIES: readonly string[] = [
  "Administración y gestión en salud",
  "Adolescentología",
  "Anatomía patológica",
  "Anestesiología",
  "Cardiología",
  "Cirugía de cabeza y cuello",
  "Cirugía de tórax y cardiovascular",
  "Cirugía general",
  "Cirugía oncológica",
  "Cirugía pediátrica",
  "Cirugía plástica",
  "Dermatología",
  "Endocrinología",
  "Gastroenterología",
  "Genética médica",
  "Geriatría",
  "Ginecología y obstetricia",
  "Hematología",
  "Inmunología y alergia",
  "Medicina de emergencias y desastres",
  "Medicina de enfermedades infecciosas y tropicales",
  "Medicina del deporte",
  "Medicina familiar y comunitaria",
  "Medicina física y de rehabilitación",
  "Medicina general",
  "Medicina hiperbárica y subacuática",
  "Medicina intensiva",
  "Medicina interna",
  "Medicina legal",
  "Medicina nuclear",
  "Medicina ocupacional y del medio ambiente",
  "Medicina oncológica",
  "Nefrología",
  "Neonatología",
  "Neumología",
  "Neurocirugía",
  "Neurología",
  "Oftalmología",
  "Ortopedia y traumatología",
  "Otorrinolaringología",
  "Patología clínica",
  "Pediatría",
  "Psiquiatría",
  "Radiología",
  "Radioterapia",
  "Reumatología",
  "Urología",
].sort((a, b) => a.localeCompare(b, "es"));

const SPECIALTY_SET = new Set(SPECIALTIES);

/** Una especialidad de la lista, por su nombre exacto. */
export const specialtySchema = (error: string) =>
  z.string({ error }).refine((name) => SPECIALTY_SET.has(name), { error });
