# Plan: reservar desde el portal

Cómo se implementa [la spec](./spec.md), en `appointments`, sobre lo que dejan
las specs 1 y 2.

## DynamoDB

Sin ítems ni índices nuevos. Lo que lee y escribe:

| Qué | Operación | Clave | Lo escribe |
|---|---|---|---|
| La sede, con su cuenta y su organización | `GetItem` | `CLINIC#<id>` / `!` | `organizations` |
| La membership del médico en la sede | `GetItem` | `USER#<id>` / `MEMBERSHIP#<clinicId>` | `organizations` |
| Su horario en la sede | `GetItem` | `USER#<id>` / `SCHEDULE#<clinicId>` | `doctors` |
| Su nombre y su tratamiento | `GetItem` | `USER#<id>` / `!` | `users` |
| Las citas del médico ese día | `Query` GSI1 | `CLINIC#<id>` / `BETWEEN APPOINTMENT#…` | `appointments` |
| El plan de la cuenta | `GetItem` | `ACCOUNT#<id>` / `SUBSCRIPTION` | `accounts` |
| La ficha por su documento, y la transacción de la spec 1 | `GetItem`, `Put`, `Update`, `ConditionCheck` | `PATIENT_DOCUMENT#…`, `PATIENT#…`, `SLOT#…`, `BOOKINGS#…`, `APPOINTMENT#…` | `appointments` |

Cada `GetItem` proyecta sólo lo que usa. La sede ahora devuelve también su
cuenta y su organización: `GET /api/booking/clinics/{clinicId}` las saca
antes de responder.

## Ruta

| Ruta | Lambda | Permisos |
|---|---|---|
| `POST /api/booking/appointments` | `ReserveAppointmentFunction` (`reserve-appointment`) | `GetItem` en `CLINIC#*`, `USER#*`, `ACCOUNT#*` y `PATIENT_DOCUMENT#*`; `PutItem` en `PATIENT#*`, `PATIENT_DOCUMENT#*`, `SLOT#*` y `APPOINTMENT#*`; `UpdateItem` en `BOOKINGS#*`; `ConditionCheckItem` en `PATIENT_DOCUMENT#*`; GSI1 sólo bajo `CLINIC#*`; SES, sólo su plantilla. |

- Pública, con la clave de API, como las lecturas del portal.
- `TableAccess` suma `dynamodb:ConditionCheckItem`, que pide el
  `ConditionCheck` de la ficha que ya existe.

## Correo

- Plantilla de SES `appointment-confirmed` (`infra/email-templates/`), con el
  asunto «Tu cita en {{clinicName}} está reservada». Se arma en
  `SignUpEmailTemplates`, que ya sabe crear plantillas.
- `SesAppointmentEmails` manda la plantilla con el nombre escrito, el médico,
  la especialidad, la sede, su dirección y la fecha. El nombre va enmascarado
  (`domain/masked-name.ts`), como pide `docs/spec/booking-masked-name/spec.md`.
- La fecha va en español y en hora de Lima: `formatClinicDateTime` en
  `src/clinic-time.ts`.

## Capas

- **Dominio:** `patient-phone.ts` (el teléfono con `libphonenumber-js/min`,
  de cualquier país, en E.164), `monthly-cap.ts` (el tope de cada plan). El
  número de documento suma sus mensajes en español.
- **Aplicación:**
  - `reserve-appointment.usecase.ts`, con su esquema de entrada: la sede y el
    médico, el horario libre (`freeSlotsOf` de la spec 2), el plan, `reservar`
    de la spec 1 y el correo;
  - los puertos `account-plans.port.ts` y `appointment-emails.port.ts`.
- **Infraestructura:** `account-plans.ts` (la suscripción, con prueba de
  contrato con `accounts`) y `email/ses/appointment-emails.ts`.
- **Handlers:** `reserve-appointment.{http,handler}.ts`.

## Pruebas

- `reserve-appointment.test.ts`: un test por criterio, por el handler, con
  `reservar` real sobre el doble en memoria.
- `appointment-emails.test.ts`: lo que se manda a SES.
- `contracts.test.ts`: el plan de la suscripción que escribe `accounts`, y la
  sede con su cuenta y su organización.
- `test/infra/backend-stack.test.ts`: la ruta pública y sus permisos, la
  plantilla y su variable.
