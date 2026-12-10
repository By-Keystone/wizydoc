# Plan: el portal de reservas con el backend nuevo

- **Sigue a** las specs del portal en backend-infra, ya mergeadas:
  - lectura: `backend-infra/docs/spec/booking-portal-read/spec.md` (#213, #214);
  - reservar: `backend-infra/docs/spec/booking-reserve/spec.md` y
    `booking-masked-name` (#215, #216);
  - el link cerrado: `backend-infra/docs/spec/booking-closed-link/spec.md`
    (#217);
  - los correos al dueño: `backend-infra/docs/spec/booking-cap-emails/spec.md`
    (#218), que no piden nada a platform.
- Todo va detrás de `BACKEND=serverless`. Sin él, nada cambia.
- Sin mockup: el portal no cambia para el paciente.

## Hoy

- **[código]** `clinic/[clinicId]/create-appointment/page.tsx` lee del api
  viejo tres cosas: los médicos (`GET /clinic/{id}/doctors`), la sede
  (`GET /clinic/{id}/location`) y el estado del link
  (`GET /clinic/{id}/booking-status`).
- **[código]** El wizard identifica al médico por `doctorProfileId`, y cada
  especialidad tiene un id.
- **[código]** Los horarios libres salen de `getDoctorSlotsAction`
  (`GET /doctor-profile/{id}/slots`) y la reserva de
  `createAppointmentAction` (`POST /appointment`, con `scheduledAt`).
- **[código]** Con el link cerrado, `MissedBookingBeacon` llama a
  `recordMissedBookingAction` (`POST /clinic/{id}/missed-bookings`) una vez al
  día por navegador (marca en `localStorage`) y descarta vistas previas y
  buscadores por su agente.
- **[código]** El api viejo no cuenta la visita de alguien con sesión de la
  misma cuenta: lee la sesión. El backend nuevo no recibe la sesión en una
  ruta pública: lo decide platform (spec del link cerrado).

## Decisiones

**D-1. La sede y sus médicos salen de una sola lectura.**
- Con `serverless`, la página pide `GET /api/booking/clinics/{clinicId}` y
  traduce la respuesta a lo que ya usa el wizard: `doctorProfileId` es el id
  del médico (su usuario) y cada especialidad usa su nombre como id.
- Si la lectura falla o la sede no existe, se ve lo mismo que hoy: «Esta sede
  todavía no tiene médicos disponibles para reservar citas.»

**D-2. Los horarios libres son de un médico en la sede.**
- `getDoctorSlotsAction` recibe también la sede y, con `serverless`, pide
  `GET /api/booking/clinics/{clinicId}/doctors/{doctorUserId}/slots`. La
  respuesta tiene la misma forma que hoy.

**D-3. Reservar manda la forma nueva.**
- Con `serverless`, `createAppointmentAction` manda a
  `POST /api/booking/appointments` la sede, el médico, la especialidad, la
  fecha y la hora por separado, y los datos del paciente en `patient`.
- Los mensajes de error del backend se muestran igual que hoy, y
  `BOOKING_CLOSED` sigue llevando a la página cerrada sin contar otra visita.

**D-4. El estado del link sale de `GET /api/booking/clinics/{clinicId}/status`.**
La respuesta tiene la misma forma que hoy.

**D-5. El visitante se reconoce con una cookie anónima.**
- `booking_visitor_id`: un `crypto.randomUUID()`, sin nada que identifique al
  paciente (lo pidió la revisión de seguridad de #217).
- `httpOnly`, `secure`, `sameSite=lax`, `path=/clinic`. Dura 30 días; se
  renueva cada vez que se usa.
- La crea la server action que la necesita (reserva perdida o reservar) si no
  existe. Platform la manda como `visitorId` a las dos rutas.
- La marca diaria en `localStorage` se queda: ahorra pedidos. El backend
  igual cuenta a cada visitante una vez al día.

**D-6. Con sesión de WizyDoc, la visita no se cuenta.**
- Si el navegador tiene una cookie de sesión (`session_id_token` o
  `session_refresh_token`), la reserva perdida no se manda y reservar va sin
  `visitorId`. El refresh token cuenta porque el ID token vence en una hora y
  el middleware no lo renueva en el portal, que es público.
- **Cambia respecto de hoy:** el api viejo excluye sólo a quien tiene sesión
  en la misma cuenta. Platform no sabe de qué cuenta es la sede sin otra
  lectura, y un paciente no tiene cuenta en WizyDoc: quien tiene sesión es
  personal de algún consultorio.

## Fuera de alcance

- La autogestión del paciente («Gestionar mi cita»).
- El uso del mes y las reservas perdidas en Inicio de la sede.
- Editar el contacto de la sede para pacientes.

## Partes

| Parte | Qué entrega | Se verifica con | Tamaño |
| --- | --- | --- | --- |
| 1 | Este plan. | Lectura. | — |
| 2 | D-1 a D-6. | e2e de `serverless` contra el falso backend. `typecheck` y `check`. | ~200 líneas |

### Archivos de la parte 2

- `platform/src/lib/api/booking/serverless.ts` (nuevo): la sede y sus
  médicos, los horarios, el estado, reservar y la reserva perdida.
- `platform/src/lib/booking-visitor.ts` (nuevo): la cookie del visitante y si
  hay sesión.
- `platform/src/app/clinic/[clinicId]/create-appointment/page.tsx` y
  `booking-wizard.tsx`.
- `platform/src/lib/actions/doctor-profile/get-slots.action.ts`,
  `appointment/create-appointment.action.ts` y
  `clinic/record-missed-booking.action.ts`.
- Pruebas: las rutas del portal en `e2e/support/fake-backend.mjs` y
  `e2e/serverless/booking-portal.spec.ts` (nuevo).

## Criterios de aceptación (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] El paciente ve la sede, elige especialidad, médico y horario, y
  reserva: ve «¡Cita reservada!» y el falso backend recibe la reserva con la
  sede, el médico, la fecha y la hora.
- [e2e] Un horario que el backend no devuelve no se ofrece.
- [e2e] Si el backend responde un error de validación, el paciente ve su
  mensaje en el paso de sus datos.
- [e2e] Con el link cerrado, el paciente ve «Este consultorio no está
  recibiendo reservas en línea por ahora» y el contacto de la sede, y el
  falso backend recibe una reserva perdida con un `visitorId`.
- [e2e] Si reservar responde `BOOKING_CLOSED`, el paciente ve la página
  cerrada y no se manda otra reserva perdida.
- [e2e] Dos visitas del mismo navegador mandan el mismo `visitorId`.
- [e2e] Con sesión de WizyDoc, abrir el link cerrado no manda reserva perdida.
- Una sede sin médicos que reciban reservas muestra el mensaje de hoy.
- Sin `serverless`, el portal sigue como hoy.
