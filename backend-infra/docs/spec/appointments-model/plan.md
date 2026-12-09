# Plan: la cita y la ficha

Cómo se implementa [la spec](./spec.md). **Los ítems y los índices de esta
página se acuerdan con el humano antes del código** (AGENTS.md, «Ciclo de
trabajo»).

## Subdominio

- **`appointments` (nuevo):** dueño de la cita, del horario tomado, del mes de
  la cuenta, de la ficha y de su documento. Los cinco van juntos porque
  reservar crea la ficha, y cada ítem tiene un solo subdominio que lo escribe
  (AGENTS.md, «Estructura»). Editar la ficha desde el panel (otra spec) vivirá
  aquí también; si algún día se separa, se separa con su prueba de contrato.
- `src/clinic-time.ts` (nuevo, en la raíz): instante ↔ fecha y hora de pared
  en `America/Lima`, y el mes de un instante. Lo usan `appointments` y, en la
  spec 2, los horarios libres.

## DynamoDB

| Ítem | `PK` | `SK` | GSI1 | GSI2 | Lo escribe |
|---|---|---|---|---|---|
| Cita | `APPOINTMENT#<id>` | `!` | `CLINIC#<clinicId>` / `APPOINTMENT#<instante>#<id>` | `PATIENT#<patientId>` / `APPOINTMENT#<instante>#<id>` | `appointments` |
| Horario tomado | `SLOT#<clinicId>#<doctorUserId>#<fecha>T<hora>` | `!` | — | — | `appointments` |
| Mes de la cuenta | `BOOKINGS#<accountId>#<AAAA-MM>` | `!` | — | — | `appointments` |
| Ficha | `PATIENT#<id>` | `!` | `ACCOUNT#<accountId>` / `PATIENT#<id>` | — | `appointments` |
| Documento de la ficha | `PATIENT_DOCUMENT#<accountId>#<tipo>#<número>` | `!` | — | — | `appointments` |

Las claves entran en `src/dynamodb/keys.ts` antes que el resto del código.

### Para qué sirve cada clave

- **GSI1 de la cita (`CLINIC#<clinicId>`):** la agenda de la sede por rango
  de fechas: los horarios libres de la spec 2, las citas de hoy de Inicio y la
  agenda. Los horarios libres de un médico filtran por `DoctorUserId`: una
  sede tiene pocos médicos, y así no hace falta otro índice. Comparte la
  partición con los miembros y los horarios de la sede, separados por el
  prefijo de `GSI1SK`.
- **GSI2 de la cita (`PATIENT#<patientId>`):** el historial de la ficha.
- **Horario tomado:** el índice único de hoy. La transacción lo escribe con
  `attribute_not_exists(PK)`; cancelar o reprogramar (otra spec) lo borra en
  la misma transacción que cambia la cita. Es por sede, como el índice de
  hoy, que es por perfil y un perfil es de una sede.
- **Mes de la cuenta:** `Count`, y la transacción hace `ADD Count 1` con la
  condición `attribute_not_exists(Count) OR Count < :cap` (sin condición si
  el plan no tiene tope). Es el ítem que la spec justifica como excepción a
  «nada de contadores».
- **GSI1 de la ficha (`ACCOUNT#<accountId>`):** la lista de pacientes de la
  cuenta (spec de la ficha). Comparte la partición con las organizaciones,
  separadas por el prefijo.
- **Documento de la ficha:** el índice único de hoy. Guarda `PatientId`.

### Reservar, en una transacción

1. Se lee el documento con lectura consistente.
2. La transacción escribe, en este orden:
   - si el documento no existía: la ficha y su documento, con
     `attribute_not_exists(PK)`;
   - si existía: un `ConditionCheck` de que sigue apuntando a la misma ficha;
   - el horario tomado, con `attribute_not_exists(PK)`;
   - el mes de la cuenta, con su condición;
   - la cita.
3. Si se cancela, se mira el motivo de cada ítem:
   - el horario: «horario tomado»;
   - el mes: «tope alcanzado»;
   - el documento (otra reserva creó la misma ficha a la vez): se reintenta
     una vez desde el paso 1.

   Otro motivo se propaga (500).

No hace falta registro de idempotencia: repetir la misma reserva choca con el
horario tomado.

## Capas

- **Dominio:** `appointment.entity.ts` (la cita y su fábrica, los estados y
  cuáles bloquean), `patient.entity.ts` (la ficha, el documento como value
  object que normaliza el número igual que el api de Railway: sin espacios,
  puntos ni guiones, en mayúsculas).
- **Aplicación:** `BookAppointment`, el caso de uso interno que usarán las
  rutas de la spec 3: recibe la sede, el médico, el paciente, la especialidad,
  la hora de pared y el tope del plan, y devuelve `booked`, `slot-taken` o
  `cap-reached`.
- **Infraestructura:** `AppointmentRepository.book` (la transacción) y los
  mappers de los cinco ítems.

## Pruebas

- `test/clinic-time.test.ts`: la conversión y el mes en los bordes (23:30 de
  Lima del último día del mes).
- `test/subdomains/appointments/book-appointment.test.ts`: un test por
  criterio, con dobles en memoria.
- `test/subdomains/appointments/dynamodb.test.ts`: la transacción, sus
  condiciones, el orden de los ítems, los motivos de cancelación y el
  reintento.
- Sin prueba de contrato todavía: esta spec no lee ítems de otro
  subdominio. La sede, el médico y el plan los lee la spec 3, con sus
  contratos.
- `test/architecture.test.ts`: el subdominio nuevo.

Sin infraestructura nueva: no hay rutas ni Lambdas todavía.
