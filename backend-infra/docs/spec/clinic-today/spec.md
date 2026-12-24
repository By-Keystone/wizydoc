# Inicio de la sede: las citas de hoy y las métricas

- **Por qué:** con `BACKEND=serverless`, Inicio de la sede todavía no muestra
  las citas de hoy ni las métricas (platform,
  `docs/features/inicio-sede-uso-mes/plan.md`, D-4). Son los bloques 3 y 4.
- **Paridad:** las dos rutas hacen lo mismo que las del api de Railway,
  `GET /clinic/:resourceId/appointments/today` y
  `GET /clinic/:resourceId/metrics`, con el médico como usuario en lugar de
  perfil ([appointments-model](../appointments-model/spec.md)).
- Sin ítems ni índices nuevos: las citas, las memberships y los horarios de una
  sede ya están en GSI1 bajo `CLINIC#<id>`.

## Quién ve qué

El rol es el de la membership que resuelve la policy: el mayor entre el
directo en la sede y el heredado de la organización, como en el api de
Railway.

| Rol en la sede | Citas de hoy | Métricas |
|---|---|---|
| `DOCTOR` | Sólo las suyas. | Sólo cuántas citas suyas hay hoy. |
| `ADMIN` | Todas las de la sede. | Citas de hoy de la sede, médicos y usuarios. |
| Otro rol | Todas las de la sede. | Sólo cuántas citas de la sede hay hoy. |

Así, el administrador de la organización que también atiende en la sede ve
todas, como hoy. Nunca se ven citas de otra sede.

**«Hoy»** es el día calendario de `America/Lima`, de 00:00 a 00:00 del día
siguiente, nunca el del servidor. Entran las citas de todos los estados,
también las canceladas, como hoy: cada una lleva su estado.

## `GET /api/clinics/{resourceId}/appointments/today`

Para cualquier plan. La policy exige sesión, correo confirmado, onboarding
terminado y ser miembro de la sede, con cualquier rol.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | Siempre; la lista puede estar vacía. | `{ "appointments": [ … ] }`, ordenadas por hora |
| 404 | No es miembro de la sede: como en toda ruta de sede, no dice si existe. | `{ "message": "No encontramos lo que buscas." }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos cargar las citas de hoy. Intenta de nuevo." }` |

Cada cita:

```json
{
  "id": "…",
  "scheduledAt": "2026-12-24T14:00:00.000Z",
  "time": "09:00",
  "durationMinutes": 30,
  "status": "PENDING",
  "specialty": "Pediatría",
  "doctor": { "name": "Ana", "lastName": "Pérez", "displayName": "Dra. Ana Pérez" },
  "patient": { "name": "Luis", "lastName": "Ramos", "phone": "+51987654321" }
}
```

- `time` es la hora de pared de la sede.
- `displayName` es el nombre del médico como lo muestra el portal de reservas.
- Del paciente van sólo el nombre, el apellido y el teléfono: los datos básicos
  que todos los planes ven. Nada de su documento, correo ni fecha de
  nacimiento.

## `GET /api/clinics/{resourceId}/metrics`

Sólo en los planes que incluyen las métricas por sede: Clínica y Red
(PRODUCT.md, «Planes»). La policy es la misma que la de las citas de hoy.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | El plan de la cuenta incluye las métricas. | `{ "appointments": 4, "doctors": 2, "memberships": 3 }` |
| 402 | El plan de la cuenta (Gratis o Consultorio) no las incluye. | `{ "message": "Tu plan no incluye las métricas de la sede." }` |
| 404 | No es miembro de la sede: como en toda ruta de sede, no dice si existe. | `{ "message": "No encontramos lo que buscas." }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos cargar las métricas de la sede. Intenta de nuevo." }` |

- `appointments`: cuántas citas de hoy ve, con la misma regla que la lista.
- `doctors`, sólo para `ADMIN`: cuántos médicos de la sede tienen horario. Un
  médico sin horario no cuenta, como hoy, porque todavía no recibe citas.
- `memberships`, sólo para `ADMIN`: cuántos miembros directos tiene la sede.
  Los que sólo heredan de la organización no cuentan, como hoy.
- Para otro rol, el cuerpo es sólo `{ "appointments" }`.
- El 402 va antes de leer nada, y no dice cuántas citas hay.

## Criterios de aceptación

Citas de hoy:
- Un `ADMIN` de la sede ve las citas de hoy de todos sus médicos, ordenadas por
  hora, con la hora de pared, el estado, la especialidad, el médico y el
  nombre, el apellido y el teléfono del paciente.
- Un `DOCTOR` ve sólo las suyas.
- El administrador de la organización que también es `DOCTOR` de la sede ve
  todas.
- No entran las citas de ayer ni las de mañana, con el corte a las 00:00 de
  Lima aunque en UTC sea otro día.
- No entran las citas de otra sede.
- Una cita cancelada de hoy entra, con su estado.
- La respuesta no lleva el documento, el correo ni la fecha de nacimiento del
  paciente.
- Sin citas, responde 200 con la lista vacía.
- Quien no es miembro de la sede recibe 404.

Métricas:
- En Clínica o Red, un `ADMIN` recibe las citas de hoy, los médicos con
  horario y los miembros directos de la sede.
- Un `DOCTOR` recibe sólo cuántas citas suyas hay hoy.
- En Gratis o Consultorio, responde 402 sin leer las citas.
- Un médico sin horario no cuenta en `doctors`.
- Quien sólo hereda de la organización no cuenta en `memberships`.
- Quien no es miembro de la sede recibe 404.

## Fuera de alcance

- Cambiar el estado de una cita desde Inicio, y «Mi día».
- Las métricas de la organización.
- Platform: va en su plan, después de esta spec.
