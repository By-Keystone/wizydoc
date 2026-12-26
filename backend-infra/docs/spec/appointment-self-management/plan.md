# Plan: autogestión de la cita

Cómo se implementan [la spec](./spec.md) y [sus
correcciones](../manage-link-corrections/spec.md), en `appointments`. Este
plan cubre la parte 2 (el link y «ver»); las demás suman su sección cuando
lleguen.

## El límite por IP

Va en su propia parte (ver «Partes»), con AWS WAF delante de la API y sin
ítems en la tabla: [su plan](../manage-link-corrections/plan.md).

## El botón del correo antes que la página

Desde esta parte, el correo de una reserva de pago trae «Gestionar mi cita»,
pero la página de platform sigue leyendo el api de Railway hasta la parte 6.
Sólo se nota en staging: en producción las reservas pasan por Railway hasta el
corte, que va después de la parte 6.

## El token

`<appointmentId>.<secreto>`: el id de la cita (ULID) y 32 bytes al azar en
base64url.
- El id dice qué ítem leer sin un índice nuevo.
- Del secreto se guarda el SHA-256 en `AccessSecretHash`, en el ítem de la
  cita. Se compara con `timingSafeEqual`.
- Sólo se crea al reservar en un plan de pago: una cita de Gratis no tiene
  hash y ningún token la abre, tampoco si la cuenta sube de plan después
  (como en el api de Railway, donde el link sólo salía en el correo).
- `RescheduleCount` se escribe en 0 al reservar; si falta, vale 0.

## Abrir el link

`ManagedAppointments.open(token, now)` lo usan «ver», cancelar y reprogramar:
1. Lee el token (`readAccessToken`): ULID y secreto de 43 caracteres.
2. Lee la cita por id (`GetItem` consistente en `APPOINTMENT#<id>`).
3. Compara el hash. Sin hash guardado, no abre.
4. Si la cita ya empezó, no abre.
5. Lee el plan de la cuenta: sin suscripción o en Gratis, no abre. Se revisa
   en cada pedido, así que bajar a Gratis apaga los links ya enviados.

Cualquier falla responde lo mismo: 404 `{message: "Este enlace ya no está
disponible.", code: "NOT_FOUND"}`.

## «Ver»

`GetManagedAppointmentUseCase` arma la vista con la sede (`findClinic`) y el
nombre del médico (`findDoctorName`, con su tratamiento), en paralelo. No lee
la ficha (correcciones, punto 1). Si ya no está la sede, el link no sirve.

El handler lee el token del cuerpo, responde con `cache-control: no-store` y,
si algo falla, registra sólo el nombre del error: ni el token ni datos del
paciente.

## Cancelar

`CancelManagedAppointmentUseCase`, en `POST /api/booking/manage/cancel`:
1. Abre el link (`ManagedAppointments.open`); si no sirve, 404.
2. Valida el cuerpo: `reason` de la lista (`domain/cancellation.ts`, con los
   textos del api de Railway) y `expectedScheduledAt` opcional
   (`managed-wall-time.schema.ts`, que usará también reprogramar). Si no, 400.
3. Si la cita ya no está activa o su hora no es la esperada, 409
   `APPOINTMENT_CHANGED`. Si faltan menos de 12 horas, 409
   `CANCEL_NOT_ALLOWED`.
4. Una transacción:
   - `Update` de la cita a `CANCELLED`, con `CancelledAt` y
     `CancellationReason`, con la condición de que siga `PENDING` o
     `CONFIRMED` y a la misma hora de pared;
   - `Delete` del horario tomado (`SLOT#…`), sólo si es de esta cita.
   Si falla una condición o choca con otra escritura, 409
   `APPOINTMENT_CHANGED`. Un pedido doble, como el segundo clic, también.
5. Responde la vista de la cita cancelada. La reserva sigue contando en el mes:
   no se toca `BOOKINGS#…`.

### Los avisos de la cancelación (4b)

Después de la transacción, dos correos de SES, cada uno por su lado: si falla
uno, el otro sale y la respuesta sigue siendo 200. Un error se registra sólo
por su nombre.
- **Al paciente** (`appointment-cancelled-patient`, «Tu cita ha sido
  cancelada»): con el mismo link de la cita, al correo que se escribió al
  reservar (`ContactEmail` en la cita) y sin nombre. No va a la ficha, como en
  el api de Railway: su correo lo pudo poner otra persona
  ([spec](../manage-link-contact-email/spec.md)). La reserva guarda ese correo
  junto con el hash del link.
- **Al médico** (`appointment-cancelled-doctor`, «Tu paciente ha cancelado su
  cita en <sede>»): la fecha, la especialidad y el motivo, con el link a su
  panel. Sin datos del paciente. El correo y el nombre del médico salen de su
  `USER#` (`DynamoDBOwnerContacts.findUser`, con su prueba de contrato).

## Los horarios para reprogramar (5a)

`GetRescheduleSlotsUseCase`, con dos rutas y una Lambda cada una:
- **`POST /api/booking/manage/slots`** (`{token, from, to}`): abre el link,
  pide los horarios del mismo médico en la sede a `GetDoctorSlotsUseCase`, el
  mismo del portal (rango, días libres y citas que ocupan), y quita los que
  empiezan a menos de 12 horas. Un rango inválido responde 400 con el mensaje
  del portal, antes de mirar el estado, como el api de Railway.
- **`POST /api/booking/manage/has-slots`** (`{token}`): si queda algún horario
  a 12 horas o más desde hoy hasta los 366 días del portal. Lee el horario
  del médico una vez y, si no tiene, responde `false` sin consultar citas.
  Después consulta las citas que ocupan de a 31 días, lo más que acepta una
  consulta, y para en el primer horario libre: en el peor caso, 12 consultas.
- Las dos miran el rango y el estado de la cita antes de leer horarios: un
  link que ya no reprograma no cuesta lecturas.
- Las dos responden 409 si no se puede reprogramar (`rescheduleConflictOf`):
  `APPOINTMENT_CHANGED` si la cita ya no está activa, y
  `RESCHEDULE_NOT_ALLOWED` a menos de 12 horas o si ya se reprogramó, con los
  mensajes de Railway. `rescheduleConflictResponse` lo usará también
  reprogramar.

## Reprogramar (5b)

`RescheduleManagedAppointmentUseCase`, en `POST /api/booking/manage/reschedule`
(`{token, scheduledAt, expectedScheduledAt?}`), en el orden del api de
Railway:
1. Abre el link; si no sirve, 404.
2. Valida `scheduledAt` y `expectedScheduledAt` con
   `managed-wall-time.schema.ts`; si no, 400.
3. 409 `APPOINTMENT_CHANGED` si la hora no es la esperada o la cita ya no
   está activa; 409 `RESCHEDULE_NOT_ALLOWED` a menos de 12 horas o si ya se
   reprogramó.
4. El horario nuevo tiene que ser uno que el portal ofrece hoy: dentro de sus
   366 días, a 12 horas o más, y libre para el mismo médico
   (`bookableBlocks` y `freeDays` del portal). Si no, 409 `SLOT_TAKEN` con el
   mensaje de Railway («Otro paciente acaba de tomar el horario del lunes 21
   de diciembre, 09:00. Elige otro.»). La cita ocupa su propio horario, así
   que la misma hora tampoco se ofrece; igual se rechaza antes de leer, porque
   el índice puede tardar en ver la cita.
5. Una transacción:
   - `Update` de la cita: la hora de pared, `ScheduledAt`, `GSI1SK` y
     `GSI2SK`, y `RescheduleCount` + 1. Con la condición de que siga activa,
     con la misma sede, médico y hora, y sin reprogramar todavía.
   - `Delete` del horario anterior, sólo si es de esta cita.
   - `Put` del horario nuevo, sólo si no existe.
   Si falla la condición de la cita o del horario anterior,
   `APPOINTMENT_CHANGED`, aunque el horario nuevo también esté tomado: elegir
   otro no serviría. Si no, si el horario nuevo está tomado o otra reserva lo
   está escribiendo, `SLOT_TAKEN`. Un choque con otra escritura de la cita es
   `APPOINTMENT_CHANGED`.
6. Responde la vista de la cita movida. `BookingMonth` y `BOOKINGS#…` no se
   tocan: reprogramar no cuenta otra vez en el tope.

### Los avisos de la reprogramación (5c)

Después de la transacción, dos correos de SES, cada uno por su lado, como al
cancelar (`sendNotices` en `self-management-notices.ts`, que usan los dos):
- **Al paciente** (`appointment-rescheduled-patient`, «Tu cita se ha
  reprogramado para el 22/12 a las 10:30»): la cita nueva, con sede,
  dirección, médico y duración, y el mismo link. Al correo de la reserva y sin
  nombre ([spec](../manage-link-contact-email/spec.md)).
- **Al médico** (`appointment-rescheduled-doctor`, «Tu paciente ha
  reprogramado la cita en <sede>»): antes y ahora, y la cita nueva, con el
  link a su panel. Sin datos del paciente. Sin el bloque de «médico anterior»
  de Railway: el cambio de médico está fuera de alcance.

El adaptador de SES (`SesSelfManagementEmails`) sirve a cancelar y a
reprogramar; cada Lambda le pasa sólo sus plantillas, que son las únicas que
puede usar.

## Infraestructura

| Lambda | Tabla |
|---|---|
| `GetManagedAppointmentFunction` | `GetItem` en `APPOINTMENT#*`, `ACCOUNT#*`, `CLINIC#*`, `USER#*` |
| `GetRescheduleSlotsFunction`, `HasRescheduleSlotsFunction` | `GetItem` en `APPOINTMENT#*`, `ACCOUNT#*`, `CLINIC#*`, `USER#*`; GSI1 sólo en `CLINIC#*`, como el portal |
| `RescheduleManagedAppointmentFunction` | `GetItem` en `APPOINTMENT#*`, `ACCOUNT#*`, `CLINIC#*`, `USER#*`; GSI1 sólo en `CLINIC#*`; `UpdateItem` en `APPOINTMENT#*`; `DeleteItem` y `PutItem` en `SLOT#*`; SES con sus dos plantillas |
| `CancelManagedAppointmentFunction` | `GetItem` en los mismos, sin la ficha; `UpdateItem` en `APPOINTMENT#*`; `DeleteItem` en `SLOT#*`; SES con sus dos plantillas |

Rutas públicas con la clave de platform, detrás del límite por IP de WAF: `POST api/booking/manage`, `manage/cancel`, `manage/slots`, `manage/has-slots` y `manage/reschedule`.

`ReserveAppointmentFunction` no cambia de permisos: el hash va en el mismo
`PutItem` de la cita.

## Partes

La parte del límite se suma como la 3, así que cancelar, reprogramar y
platform pasan a ser la 4, la 5 y la 6.

1. La spec (#245).
2. El link: el token al reservar, «Gestionar mi cita» en el correo, «ver» y
   la spec de correcciones.
3. El límite por IP de las rutas del link, con AWS WAF.
4. Cancelar: 4a la ruta y la transacción, 4b los correos al paciente y al
   médico.
5. Reprogramar: 5a los horarios, 5b la ruta y la transacción, 5c los
   correos.
6. Platform.
