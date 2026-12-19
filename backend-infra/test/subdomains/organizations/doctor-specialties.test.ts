import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthorizeRequestUseCase } from "../../../src/authorization/application/authorize-request.usecase";
import type { Membership } from "../../../src/authorization/domain/membership.entity";
import { SPECIALTIES } from "../../../src/specialties";
import { GetMySpecialtiesUseCase } from "../../../src/subdomains/organizations/application/get-my-specialties.usecase";
import { UpdateMySpecialtiesUseCase } from "../../../src/subdomains/organizations/application/update-my-specialties.usecase";
import { handleGetMySpecialties } from "../../../src/subdomains/organizations/handlers/get-my-specialties.http";
import { handleListSpecialties } from "../../../src/subdomains/organizations/handlers/list-specialties.http";
import { handleUpdateMySpecialties } from "../../../src/subdomains/organizations/handlers/update-my-specialties.http";
import {
  buildUser,
  InMemoryClinicOrganizations,
  InMemoryDoctorSpecialties,
  InMemoryOrganizationDirectory,
  InMemoryUsers,
  privateEvent,
  readDeclaredPolicy,
} from "../../fakes";

// Los criterios de docs/spec/doctor-specialties/spec.md.

const listPolicy = readDeclaredPolicy("ListSpecialtiesFunction");
const getPolicy = readDeclaredPolicy("GetMySpecialtiesFunction");
const updatePolicy = readDeclaredPolicy("UpdateMySpecialtiesFunction");
const ORGANIZATION_ID = "01M6MSQWFCK15Q3X04AQEQ0SB0";
const CLINIC_ID = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const OTHER_CLINIC_ID = "01M6MSQWFCK15Q3X04AQEQ0SD2";

const user = buildUser();
const membershipOf = (
  resourceId: string,
  role: Membership["role"],
  resourceType: Membership["resourceType"] = "CLINIC",
): Membership => ({
  resourceId,
  resourceType,
  accountId: user.accountId,
  role,
});
const doctorHere = membershipOf(CLINIC_ID, "DOCTOR");
const organizationAdmin = membershipOf(
  ORGANIZATION_ID,
  "ADMIN",
  "ORGANIZATION",
);

const specialtiesFlow = ({
  memberships = [organizationAdmin, doctorHere],
  saved = ["Dermatología"] as string[] | null,
  onboardingCompleted = true,
}: {
  memberships?: Membership[];
  saved?: string[] | null;
  onboardingCompleted?: boolean;
} = {}) => {
  const users = new InMemoryUsers([user]);
  if (!onboardingCompleted) users.incompleteOnboarding.add(user.id);
  users.memberships.set(user.id, memberships);
  const clinics = new InMemoryClinicOrganizations();
  clinics.organizationIds.set(CLINIC_ID, ORGANIZATION_ID);
  clinics.organizationIds.set(OTHER_CLINIC_ID, ORGANIZATION_ID);
  const directory = new InMemoryOrganizationDirectory();
  directory.organizations.set(ORGANIZATION_ID, {
    id: ORGANIZATION_ID,
    name: "Consultorio Paredes",
    clinics: [
      { id: CLINIC_ID, name: "Miraflores", address: "Av. Larco 123" },
      {
        id: OTHER_CLINIC_ID,
        name: "San Isidro",
        address: "Av. Javier Prado 456",
      },
    ],
  });
  const specialties = new InMemoryDoctorSpecialties();
  if (saved) specialties.byDoctor.set(`${user.id}#${CLINIC_ID}`, saved);
  const authorize = (policy: typeof getPolicy) =>
    new AuthorizeRequestUseCase(users, clinics, policy);
  const parse = (response: { statusCode: number; body: string }) => ({
    status: response.statusCode,
    body: JSON.parse(response.body),
  });
  return {
    specialties,
    list: async () =>
      parse(
        await handleListSpecialties(privateEvent(), {
          authorizeRequest: authorize(listPolicy),
        }),
      ),
    get: async (clinicId = CLINIC_ID) =>
      parse(
        await handleGetMySpecialties(privateEvent({ resourceId: clinicId }), {
          authorizeRequest: authorize(getPolicy),
          getMySpecialties: new GetMySpecialtiesUseCase(specialties, directory),
        }),
      ),
    put: async (body: unknown, clinicId = CLINIC_ID) =>
      parse(
        await handleUpdateMySpecialties(
          privateEvent({ resourceId: clinicId, body: JSON.stringify(body) }),
          {
            authorizeRequest: authorize(updatePolicy),
            updateMySpecialties: new UpdateMySpecialtiesUseCase(
              specialties,
              directory,
            ),
          },
        ),
      ),
  };
};

test("GET /api/specialties devuelve las 47 especialidades de la lista, en orden alfabético, también a quien no terminó el onboarding", async () => {
  const { status, body } = await specialtiesFlow({
    memberships: [],
    onboardingCompleted: false,
  }).list();

  assert.equal(status, 200);
  // La lista de la spec, tal cual y en su orden.
  assert.deepEqual(body.specialties, [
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
  ]);
  assert.deepEqual(body.specialties, SPECIALTIES);
});

test("el dueño lee sus especialidades en su sede, con canEdit: true", async () => {
  const { status, body } = await specialtiesFlow().get();

  assert.equal(status, 200);
  assert.deepEqual(body, { specialties: ["Dermatología"], canEdit: true });
});

test("el administrador que queda como médico de una sede sin especialidades lee []", async () => {
  const { body } = await specialtiesFlow({ saved: [] }).get();

  assert.deepEqual(body, { specialties: [], canEdit: true });
});

test("el médico invitado sólo a la sede lee las suyas con canEdit: false", async () => {
  const { status, body } = await specialtiesFlow({
    memberships: [doctorHere],
  }).get();

  assert.equal(status, 200);
  assert.deepEqual(body, { specialties: ["Dermatología"], canEdit: false });
});

test("quien es miembro de la sede pero no atiende ahí recibe 403 al leer y al guardar", async () => {
  // Administrador de la organización, sin membership DOCTOR en la sede.
  const flow = specialtiesFlow({ memberships: [organizationAdmin] });

  const read = await flow.get();
  const saved = await flow.put({ specialties: ["Pediatría"] });

  assert.equal(read.status, 403);
  assert.equal(saved.status, 403);
  assert.deepEqual(saved.body, {
    message: "No tienes permiso para hacer esto.",
  });
});

test("quien no es miembro de la sede recibe 404", async () => {
  const flow = specialtiesFlow({
    memberships: [membershipOf(OTHER_CLINIC_ID, "DOCTOR")],
  });

  assert.equal((await flow.get()).status, 404);
  assert.equal((await flow.put({ specialties: ["Pediatría"] })).status, 404);
});

test("el administrador de la organización que atiende en la sede reemplaza sus especialidades (el link de reservas las lee en contracts.test.ts de appointments)", async () => {
  const flow = specialtiesFlow();

  const { status, body } = await flow.put({
    specialties: ["Ginecología y obstetricia", "Medicina general"],
  });

  assert.equal(status, 200);
  assert.deepEqual(body, {
    specialties: ["Ginecología y obstetricia", "Medicina general"],
    canEdit: true,
  });
  assert.deepEqual(flow.specialties.byDoctor.get(`${user.id}#${CLINIC_ID}`), [
    "Ginecología y obstetricia",
    "Medicina general",
  ]);
});

test("el médico invitado sólo a la sede recibe 403 al guardar", async () => {
  const flow = specialtiesFlow({ memberships: [doctorHere] });

  const { status } = await flow.put({ specialties: ["Pediatría"] });

  assert.equal(status, 403);
  assert.deepEqual(flow.specialties.byDoctor.get(`${user.id}#${CLINIC_ID}`), [
    "Dermatología",
  ]);
});

test("guardar ninguna, más de 5, repetidas o alguna fuera de la lista responde 400 con su mensaje y no cambia nada", async () => {
  const flow = specialtiesFlow();

  for (const body of [
    { specialties: [] },
    {
      specialties: [
        "Cardiología",
        "Dermatología",
        "Geriatría",
        "Neurología",
        "Pediatría",
        "Urología",
      ],
    },
    { specialties: ["Pediatría", "Pediatría"] },
    { specialties: ["Odontología"] },
    { specialties: "Pediatría" },
    {},
  ]) {
    const response = await flow.put(body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.deepEqual(response.body, {
      message: "Elige de 1 a 5 especialidades de la lista.",
    });
  }
  assert.deepEqual(flow.specialties.byDoctor.get(`${user.id}#${CLINIC_ID}`), [
    "Dermatología",
  ]);
});

test("una especialidad guardada antes, fuera de la lista, se lee tal cual", async () => {
  const { body } = await specialtiesFlow({ saved: ["Dermatologia"] }).get();

  assert.deepEqual(body.specialties, ["Dermatologia"]);
});
