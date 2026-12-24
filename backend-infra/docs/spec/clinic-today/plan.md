# Plan: las citas de hoy y las métricas de la sede

Cómo se implementa [la spec](./spec.md), en `appointments`.

## Datos

Sin ítems ni índices nuevos. Todo se lee de GSI1 bajo `CLINIC#<id>`:

| Qué | Cómo |
|---|---|
| Las citas de hoy | `GSI1SK BETWEEN APPOINTMENT#<00:00 de hoy> AND APPOINTMENT#<00:00 de mañana>`. El sufijo `#<id>` deja fuera las de las 00:00 de mañana. |
| Los médicos con horario | `begins_with(GSI1SK, SCHEDULE#)`, como el portal. |
| Los miembros directos | `begins_with(GSI1SK, MEMBER#)`, con `ItemType = MEMBERSHIP`. |

- El paciente y el nombre del médico se leen con `GetItem` por cita, en
  paralelo y una vez por persona. Del paciente, sólo `Name`, `LastName` y
  `Phone` (`ProjectionExpression`).
- Las 00:00 de hoy y de mañana son horas de pared de Lima, convertidas con
  `clinic-time.ts`.

## Capas (`appointments`)

- **Dominio:** `plan-features.ts`, qué planes incluyen las métricas (Clínica y
  Red).
- **Aplicación:**
  - `clinic-today.ts`, el día de hoy y a quién ve cada rol;
  - `get-today-appointments.usecase.ts`;
  - `get-clinic-metrics.usecase.ts`;
  - `ports/clinic-day.port.ts`.
- **Infraestructura:**
  - `clinic-day.ts`, las citas, el paciente y los miembros;
  - el nombre del médico y los horarios, del `DynamoDBBookingDirectory` que ya
    existe.
- **Handlers:** uno por ruta, con `handlePrivateRoute`. El rol es el de
  `request.membership`, que ya es el mayor entre el directo y el heredado.

## Infraestructura

| Lambda | Policy | Tabla | Índice GSI1 |
|---|---|---|---|
| `GetTodayAppointmentsFunction` | `member`, `CLINIC` | `GetItem` `PATIENT#*`, `USER#*` | `CLINIC#*` |
| `GetClinicMetricsFunction` | `member`, `CLINIC` | `GetItem` `ACCOUNT#*` | `CLINIC#*` |

## Pruebas

- `test/subdomains/appointments/clinic-today.test.ts`: un test por criterio.
- `test/subdomains/appointments/dynamodb.test.ts`: las consultas y el corte
  del día.
- `test/infra/backend-stack.test.ts`: las rutas, las policies y los permisos.
