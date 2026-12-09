# Plan: ver el portal de reservas

Cómo se implementa [la spec](./spec.md). Vive en `appointments`, que ya es
dueño de la cita y será quien reserve (spec 3).

## DynamoDB

Sin ítems ni índices nuevos. `appointments` lee ítems de otros tres
subdominios, cada uno con su propio esquema detrás de un puerto y su prueba de
contrato:

| Lectura | Operación | Clave | Lo escribe |
|---|---|---|---|
| La sede | `GetItem` | `CLINIC#<id>` / `!` | `organizations` |
| Las memberships directas de la sede | `Query` GSI1 | `CLINIC#<id>` / `begins_with MEMBER#` | `organizations` |
| Los horarios de la sede | `Query` GSI1 | `CLINIC#<id>` / `begins_with SCHEDULE#` | `doctors` |
| El horario de un médico en la sede | `GetItem` | `USER#<id>` / `SCHEDULE#<clinicId>` | `doctors` |
| La membership de un médico en la sede (horarios libres) | `GetItem` | `USER#<id>` / `MEMBERSHIP#<clinicId>` | `organizations` |
| El nombre y el tratamiento del médico | `GetItem`, uno por médico, en paralelo | `USER#<id>` / `!` | `users` |
| Las citas de la sede en el rango | `Query` GSI1 | `CLINIC#<id>` / `BETWEEN APPOINTMENT#<desde> AND APPOINTMENT#<hasta>` | `appointments` |

- Toda consulta revisa `ItemType` y recorre todas sus páginas
  (`queryAllPages`). Cada `GetItem` proyecta sólo lo que usa: el ítem del
  usuario guarda también su correo y su teléfono, y estas Lambdas son
  públicas.
- **Un médico sin nombre guardado no recibe reservas** en ninguna de las dos
  rutas: no hay nombre público que mostrar. Hoy no pasa, porque el nombre se
  guarda en el primer paso del onboarding, antes de que exista una sede.
- Las citas se filtran después por médico y por estado que bloquea. El límite
  superior `APPOINTMENT#<hasta>` deja afuera las citas de ese instante, porque
  sus claves siguen con `#<id>`: el rango es semiabierto, como el de hoy.
- El índice es eventualmente consistente: una cita recién reservada puede
  tardar en quitar su bloque. Se acepta, porque reservar ese bloque igual
  responde «horario tomado» (spec 1).

## Rutas

| Ruta | Lambda | Lee |
|---|---|---|
| `GET /api/booking/clinics/{clinicId}` | `GetBookingClinicFunction` (`get-booking-clinic`) | `GetItem` `CLINIC#*` y `USER#*`; GSI1, sólo `CLINIC#*` |
| `GET /api/booking/clinics/{clinicId}/doctors/{doctorUserId}/slots` | `GetDoctorSlotsFunction` (`get-doctor-slots`) | `GetItem` `CLINIC#*` y `USER#*`; GSI1, sólo `CLINIC#*` |

- Públicas: sin autorizador ni policy, con la clave de API (el
  `apiKeyRequired` por defecto del gateway). No escriben nada.
- Del índice sólo pueden consultar las particiones de las sedes
  (`dynamodb:LeadingKeys` `CLINIC#*`): GSI1 también guarda las fichas de los
  pacientes y los usuarios por correo, y estas son las Lambdas más expuestas.
- Viven bajo `/api/booking/…` y no bajo `/api/clinics/{resourceId}/…`: el
  gateway exige el mismo nombre de parámetro en cada nivel del árbol, y así lo
  público no se mezcla con las rutas privadas de la sede.
- Las rutas públicas son las primeras con parámetros: `PublicApiGatewayEvent`
  (en `src/http/api-gateway.ts`) suma `pathParameters` y
  `queryStringParameters`.

## Capas

- **Raíz:** `src/clinic-time.ts` suma `addDays` y `dayOfWeekOf`. El día de
  hoy de la sede es `toWallTime(now).date`.
- **Dominio:** `domain/doctor-name.ts` (el nombre público, con el
  tratamiento), `domain/slots.ts` (los bloques de un día a partir del horario,
  las citas tomadas y la hora de ahora).
- **Aplicación:**
  - `ports/booking-directory.port.ts`: la sede, los médicos que atienden en
    ella con sus especialidades, los horarios de la sede y de un médico, y los
    nombres.
  - `get-booking-clinic.usecase.ts`: la sede y los médicos que reciben
    reservas.
  - `get-doctor-slots.usecase.ts`, con su esquema de entrada (las reglas del
    rango): los días con sus bloques libres.
- **Infraestructura:** `booking-directory.ts` implementa el puerto;
  `AppointmentRepository` suma `findBlockingWallTimes(clinicId, doctorUserId,
  desde, hasta)`.
- **Handlers:** `get-booking-clinic.{http,handler}.ts` y
  `get-doctor-slots.{http,handler}.ts`, con sus mensajes en
  `http-messages.ts`.

## Pruebas

- `test/subdomains/appointments/get-booking-clinic.test.ts` y
  `get-doctor-slots.test.ts`: un test por criterio, por el handler, con dobles
  en memoria.
- `test/subdomains/appointments/dynamodb.test.ts`: las lecturas nuevas.
- `test/subdomains/appointments/contracts.test.ts`: la sede y la membership
  (`organizations`), el horario (`doctors`) y el usuario (`users`) que lee
  `booking-directory.ts` son los que escriben sus dueños.
- `test/clinic-time.test.ts`: `addDays` en el fin de mes.
- `test/infra/backend-stack.test.ts`: las dos rutas, sin autorizador y con
  clave de API, y sus permisos (sólo lectura).
