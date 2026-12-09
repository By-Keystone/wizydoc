# Plan: el link cerrado

Cómo se implementa [la spec](./spec.md), en `appointments`.

## DynamoDB

**Ítem nuevo, acordado con el humano el 9 de diciembre de 2026:** la reserva
perdida.

| Ítem | `PK` | `SK` | Atributos | Lo escribe |
|---|---|---|---|---|
| Reserva perdida | `MISSED_BOOKINGS#<accountId>#<AAAA-MM>` | `<clinicId>#<AAAA-MM-DD>#<NN>` | `ItemType = MISSED_BOOKING`, `AccountId`, `ClinicId`, `CreatedAt`, `DeleteAfter` | `appointments` |

- **Una por visita, sin contador** (AGENTS.md de la raíz). El mes de Lima va
  en la partición: Inicio contará las del mes con una consulta
  `Select: COUNT`. La clave de orden empieza por la sede y el día: las del
  día se cuentan con `begins_with`, con lectura consistente.
- **El máximo de 50 por sede y día es exacto.** `NN` es el número de la
  reserva perdida en el día (`00` a `49`): la siguiente toma el número que da
  la cuenta, con `attribute_not_exists(PK)`. Si dos visitas a la vez leen la
  misma cuenta, sólo una escribe; la otra no se registra, y la respuesta es la
  misma. Lo pidió la revisión de seguridad: con un ULID, una ráfaga de
  pedidos simultáneos pasaba el máximo. El acuerdo con el humano era un ULID
  en ese lugar; el ítem y su partición no cambian.
- **Se borran solas al año** (`DeleteAfter`, el TTL de la tabla).
- Las claves entran en `src/dynamodb/keys.ts` (`missedBookingsPk`,
  `missedBookingSk` y `missedBookingsOfClinicOnPrefix`): quien escribe y
  quien cuenta usan las mismas funciones.

**Lecturas que ya existían:**

| Qué | Operación | Clave |
|---|---|---|
| La sede, con su contacto (`PatientContact`, opcional) | `GetItem` | `CLINIC#<id>` / `!` |
| El plan de la cuenta | `GetItem` | `ACCOUNT#<id>` / `SUBSCRIPTION` |
| Las reservas del mes de la cuenta | `GetItem`, consistente | `BOOKINGS#<accountId>#<AAAA-MM>` / `!` |
| Los médicos que reciben reservas | Las de la spec 2 | `USER#…`, GSI1 `CLINIC#…` |

`PatientContact` no lo escribe nadie todavía: llega con la configuración de
la sede. Mientras tanto el contacto es `null`.

## Rutas

| Ruta | Lambda | Permisos |
|---|---|---|
| `GET /api/booking/clinics/{clinicId}/status` | `GetBookingStatusFunction` (`get-booking-status`) | `GetItem` en `CLINIC#*`, `ACCOUNT#*` y `BOOKINGS#*`. Sin índice. |
| `POST /api/booking/clinics/{clinicId}/missed-bookings` | `RecordMissedBookingFunction` (`record-missed-booking`) | `GetItem` en `CLINIC#*`, `USER#*`, `ACCOUNT#*` y `BOOKINGS#*`; `Query` y `PutItem` en `MISSED_BOOKINGS#*`; GSI1 sólo bajo `CLINIC#*`. |

`ReserveAppointmentFunction` suma `Query` y `PutItem` en `MISSED_BOOKINGS#*`.

## Capas

- **Aplicación:**
  - `booking-link.ts`: si el link de la cuenta está cerrado (el plan y las
    reservas del mes de Lima en curso);
  - `get-booking-status.usecase.ts`;
  - `missed-booking-recorder.ts`: registra con el máximo diario. Lo usan la
    ruta de reservas perdidas y reservar con `BOOKING_CLOSED`;
  - `record-missed-booking.usecase.ts`: la sede, el link cerrado (primero,
    para no leer médicos con el link abierto) y sus médicos (con
    `GetBookingClinicUseCase` de la spec 2);
  - el puerto `missed-bookings.port.ts`.
- **Infraestructura:** `missed-bookings.ts`, y `AppointmentRepository` suma
  `countBookings`. El directorio de la sede suma `PatientContact`.
- **Handlers:** `get-booking-status.*` y `record-missed-booking.*`.
- Reservar recibe `MissedBookingRecorder` y, con `BOOKING_CLOSED`, registra
  la reserva perdida dentro de un `try`.
- **Para platform:** después de un `BOOKING_CLOSED` al reservar, no llamar a
  `POST …/missed-bookings`: el backend ya registró esa visita.

## Pruebas

- `booking-closed-link.test.ts`: los criterios de las dos rutas.
- `reserve-appointment.test.ts`: los dos criterios de reservar.
- `dynamodb.test.ts`: la reserva perdida (clave, mes de Lima, TTL), su
  conteo y las reservas del mes.
- `test/infra/backend-stack.test.ts`: las dos rutas públicas y sus permisos.
  `accessByAction` lista aparte la consulta al índice
  (`dynamodb:Query (índice)`), porque una Lambda puede consultar la tabla y el
  índice con particiones distintas.
