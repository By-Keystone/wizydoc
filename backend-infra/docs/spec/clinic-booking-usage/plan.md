# Plan: el uso del mes en Inicio de la sede

Cómo se implementa [la spec](./spec.md), en `appointments`, que es dueño de
las reservas del mes y de las reservas perdidas.

## DynamoDB

**Sin ítems ni índices nuevos.** Tres lecturas:

| Qué | Operación | Clave |
|---|---|---|
| El plan de la cuenta | `GetItem` | `ACCOUNT#<cuenta>` / `SUBSCRIPTION` (de `accounts`, ya con contrato) |
| Las reservas del mes | `GetItem` consistente | `BOOKINGS#<cuenta>#<AAAA-MM>` / `!` |
| Las reservas perdidas del mes | `Query` con `Select: COUNT`, paginado | `MISSED_BOOKINGS#<cuenta>#<AAAA-MM>`, filtrando `ItemType = MISSED_BOOKING` |

- **Las reservas perdidas son de toda la cuenta** (r-5 del PRD): la partición
  del mes entera, de todas las sedes. El filtro descarta las marcas de los
  visitantes (`v#`), que viven dos días: se leen, pero son pocas. Con varias
  sedes, contar con `begins_with(<sede>#n#)` pediría una consulta por sede.
- **Paginado:** `Select: COUNT` corta a 1 MB leído; se suma cada página hasta
  que no hay `LastEvaluatedKey`.
- **La cuenta** es la de la membership que resolvió la policy (la cuenta de la
  sede), nunca un dato del pedido.

## Capas

- **Dominio:** `monthly-cap.ts` suma `renewalDayOf(month)`, el 1 del mes
  siguiente en `AAAA-MM-DD`.
- **Aplicación:**
  - `get-booking-usage.usecase.ts`: el plan (sin suscripción, error → 500),
    el mes de Lima de ahora (`clinicMonthOf`), las dos cuentas en paralelo y el
    plan siguiente;
  - `IMissedBookings` suma `countForAccountIn(accountId, month)`.
- **Infraestructura:** `DynamoDBMissedBookings.countForAccountIn`.
- **Handlers:** `get-booking-usage.http.ts` y `.handler.ts`, con
  `handlePrivateRoute` y el mensaje de error de la spec.

## Infraestructura

`GetBookingUsageFunction`, en `GET /api/clinics/{resourceId}/booking-usage`:

- policy `{ member: true, resourceType: "CLINIC", roles: ["ADMIN"] }`;
- `GetItem` en `ACCOUNT#*` y `BOOKINGS#*`, y `Query` en `MISSED_BOOKINGS#*`.

## Pruebas

- `clinic-booking-usage.test.ts`: los criterios, con el caso de uso y el
  handler.
- `dynamodb.test.ts`: contar las reservas perdidas de la cuenta (clave,
  filtro, paginado).
- `test/infra/backend-stack.test.ts`: la ruta, su policy y sus permisos.
