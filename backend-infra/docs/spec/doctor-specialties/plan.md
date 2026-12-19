# Plan: las especialidades del médico, de una lista fija

Cómo se implementa [la spec](./spec.md).

## La lista

`src/specialties.ts`, en la raíz de `src/`: la usa `organizations` («Dónde
atiendes», y después el onboarding) y la puede usar quien la necesite. Exporta
`SPECIALTIES` (ordenada con `localeCompare("es")`) y `specialtySchema`.

## DynamoDB

**Sin ítems ni índices nuevos.** Las especialidades siguen en `Specialties`
de la membership `DOCTOR` de la sede (`USER#<usuario>` /
`MEMBERSHIP#<sede>`), que escribe `organizations`. El portal ya las lee de ahí
(`booking-directory.ts`, con su contrato).

| Qué | Operación | Clave |
|---|---|---|
| Las especialidades del usuario en la sede | `GetItem` | `USER#<usuario>` / `MEMBERSHIP#<sede>` |
| La organización de la sede, para `canEdit` | `GetItem` | `CLINIC#<sede>` / `!` |
| Reemplazarlas | `UpdateItem` `SET Specialties`, con `ItemType = MEMBERSHIP AND Role = DOCTOR` | `USER#<usuario>` / `MEMBERSHIP#<sede>` |

- **Atiende** si la membership directa que resolvió la policy es `DOCTOR` de la
  sede, como el horario.
- **Puede cambiarlas** si entre las memberships que leyó la policy hay una
  `ADMIN` de la organización de la sede.

## Capas (`organizations`)

- **Dominio:** el contrato `IDoctorSpecialties` (`find` y `replace`).
- **Aplicación:**
  - `doctor-in-clinic.ts`: atiende y es administrador de su organización;
  - `get-my-specialties.usecase.ts` y `update-my-specialties.usecase.ts`, con
    su esquema (de 1 a 5, de la lista, sin repetir).
- **Infraestructura:** `DoctorSpecialtiesRepository`, y
  `OrganizationDirectory.findClinics`, que ya existe, para la organización.
- **Handlers:** `list-specialties`, `get-my-specialties` y
  `update-my-specialties`. La sede del camino sale de `src/http/route-clinic.ts`,
  que pasa a la raíz para compartirlo con `doctors`.

## Infraestructura

| Función | Ruta | Policy | Tabla |
|---|---|---|---|
| `ListSpecialtiesFunction` | `GET /api/specialties` | `{ onboardingCompleted: false }` | — |
| `GetMySpecialtiesFunction` | `GET /api/clinics/{resourceId}/doctors/me/specialties` | `{ member: true, resourceType: "CLINIC" }` | `GetItem` en `USER#*` |
| `UpdateMySpecialtiesFunction` | `PUT` la misma | la misma | `UpdateItem` en `USER#*` |

La sede (`GetItem` en `CLINIC#*`) ya la puede leer la policy de toda ruta de
sede.

## Pruebas

- `test/subdomains/organizations/doctor-specialties.test.ts`: los criterios.
- `dynamodb.test.ts` de `organizations`: leer y reemplazar (clave y condición).
- `test/subdomains/appointments/contracts.test.ts`: el portal lee las
  especialidades que reemplaza `organizations`.
- `test/infra/backend-stack.test.ts`: las rutas, sus policies y sus permisos.
