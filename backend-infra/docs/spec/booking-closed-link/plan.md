# Plan: el link cerrado

Cómo se implementa [la spec](./spec.md), en `appointments`.

## DynamoDB

**Ítems nuevos, acordados con el humano el 9 de diciembre de 2026:** la
reserva perdida y la marca del visitante (la opción 2 de la spec: contar
personas y no visitas).

| Ítem | `PK` | `SK` | Atributos | Lo escribe |
|---|---|---|---|---|
| Reserva perdida | `MISSED_BOOKINGS#<accountId>#<AAAA-MM>` | `<clinicId>#n#<AAAA-MM-DD>#<ulid>` | `ItemType = MISSED_BOOKING`, `AccountId`, `ClinicId`, `CreatedAt`, `DeleteAfter` | `appointments` |
| Marca del visitante | `MISSED_BOOKINGS#<accountId>#<AAAA-MM>` | `<clinicId>#v#<AAAA-MM-DD>#<visitorId>` | `ItemType = MISSED_BOOKING_VISITOR`, los mismos | `appointments` |

- **Una por visitante y día, sin contador** (AGENTS.md de la raíz). El mes de
  Lima va en la partición y la clase (`n` o `v`) va antes del día: Inicio
  contará las del mes con `Select: COUNT` y `begins_with(<clinicId>#n#)`, sin
  filtro, y las del día se cuentan con `begins_with(<clinicId>#n#<día>#)`,
  con lectura consistente.
- **Se escriben juntas**, en una transacción con dos `Put` y
  `attribute_not_exists(PK)`. La reserva perdida lleva un ULID nuevo, así que
  sólo la marca puede chocar: si ya existe, o la transacción choca con otro
  pedido del mismo visitante, ya se contó hoy en la sede y no suma. Cualquier
  otro motivo de cancelación es un fallo de DynamoDB y se propaga. La
  respuesta es la misma en todos los casos.
- **El máximo de 500 por sede y día es aproximado.** Se cuenta y después se
  escribe, así que una ráfaga de pedidos simultáneos lo pasa por los que
  lleguen juntos. Sólo frena a un script que cambia de `visitorId` en cada
  pedido, y lo cierra el límite por IP (WIZ-44). Decidido con el humano el 9
  de diciembre de 2026: se descartó numerar las reservas perdidas del día
  (`000` a `499`), que hacía exacto el máximo pero perdía a una persona real
  cuando dos llegaban a la vez.
- **El `visitorId` no identifica a nadie:** es un valor al azar de la cookie
  de platform (`domain/visitor-id.ts`, 16 a 64 caracteres `[A-Za-z0-9_-]`).
- **Se borran solas** (`DeleteAfter`, el TTL de la tabla): la reserva
  perdida a los 32 días, porque sólo se muestra en el mes de Lima en curso y
  32 días cubren cualquier mes aunque se escriba el día 1 (decidido con el
  humano el 9 de diciembre de 2026); la marca del visitante a los dos días, porque sólo sirve el
  día en que se escribe y guardar más un identificador del navegador
  permitiría seguirlo entre cuentas (revisión de seguridad, Ley 29733).
- Las claves entran en `src/dynamodb/keys.ts` (`missedBookingsPk`,
  `missedBookingSk`, `missedBookingVisitorSk` y
  `missedBookingsOfClinicOnPrefix`): quien escribe y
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
- Reservar acepta `visitorId` opcional: con `BOOKING_CLOSED` registra la
  reserva perdida sólo si viene. Uno mal formado se ignora (`.catch`), para
  que una cookie vieja no bloquee la reserva.
- **Para platform:** crear la cookie `visitorId` y mandarla en
  `POST …/missed-bookings` y al reservar; después de un `BOOKING_CLOSED` al
  reservar, no llamar a `POST …/missed-bookings`.

## Pruebas

- `booking-closed-link.test.ts`: los criterios de las dos rutas.
- `reserve-appointment.test.ts`: los dos criterios de reservar.
- `dynamodb.test.ts`: la reserva perdida y la marca del visitante (claves,
  mes de Lima, TTL, la transacción y sus cancelaciones), su conteo y las
  reservas del mes.
- `test/infra/backend-stack.test.ts`: las dos rutas públicas y sus permisos.
  `accessByAction` lista aparte la consulta al índice
  (`dynamodb:Query (índice)`), porque una Lambda puede consultar la tabla y el
  índice con particiones distintas.
