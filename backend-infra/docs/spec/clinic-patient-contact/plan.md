# Plan: el «WhatsApp o teléfono para pacientes» de la sede

Cómo se implementa [la spec](./spec.md).

## Datos

`Phone`, opcional, en el ítem de la sede (`CLINIC#<id>`). Lo escribe
`organizations`, dueño del ítem, con un `UpdateItem`:
- `SET #Phone` con el número;
- `REMOVE #Phone` para quitarlo;
- con la condición `ItemType = CLINIC` y `AccountId` de la cuenta que resolvió
  la policy, para no crear un ítem ni escribir en otra cuenta. Si falla, 404,
  como el api de Railway.

## `organizations`

- **Dominio:** `clinic-phone.ts`, con las reglas del número de
  `normalizePatientContact` del api de Railway.
- **Aplicación:** `update-clinic-phone.usecase.ts`, con el esquema de la
  entrada, y su repositorio `clinic-phones.repository.ts`.
- **Handler:** `update-clinic-phone`, con la policy
  `{ member, CLINIC, roles: [ADMIN] }`.

## `appointments`

- `DynamoDBBookingDirectory.findClinic` lee `Phone` en lugar de
  `PatientContact`. Lo usan el estado del link y el aviso al dueño.
- `GetBookingUsageUseCase` recibe la sede y devuelve su número. La policy ya
  puede leer `CLINIC#*`.

## Infraestructura

`UpdateClinicPhoneFunction`, en `PUT /api/clinics/{resourceId}/patient-contact`.
Además de lo de la policy, sólo `UpdateItem` sobre `CLINIC#*`.

## Pruebas

- `test/subdomains/organizations/clinic-patient-contact.test.ts`: los criterios
  de la ruta, las reglas del número y la escritura.
- `test/subdomains/appointments/contracts.test.ts`: lo que escribe
  `organizations` es lo que lee el directorio de la sede.
- `clinic-booking-usage.test.ts`: el uso del mes trae el número.
- `backend-stack.test.ts`: la ruta y sus permisos.
