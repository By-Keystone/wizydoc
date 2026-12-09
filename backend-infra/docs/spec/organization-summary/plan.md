# Plan: el resumen de la organización

Cómo se implementa [la spec](./spec.md). Vive en el subdominio
`organizations`, dueño de las sedes y las memberships. Los horarios son de
`doctors`: `organizations` los lee con su propio esquema, detrás de un puerto.

## DynamoDB

Sin ítems ni índices nuevos. Todo sale de GSI1, que ya agrupa lo que hace
falta:

| Lectura | `GSI1PK` | `GSI1SK` | `ItemType` | Atributos que se usan | Lo escribe |
|---|---|---|---|---|---|
| Las sedes de la organización | `ORG#<id>` | `begins_with CLINIC#` | `CLINIC` | `Id` | `organizations` |
| Los miembros de cada sede | `CLINIC#<id>` | `begins_with MEMBER#` | `MEMBERSHIP` | `UserId`, `Role` | `organizations` |
| Los horarios de cada sede | `CLINIC#<id>` | `begins_with SCHEDULE#` | `SCHEDULE` | `UserId` | `doctors` |

- Cada consulta revisa `ItemType` antes de mapear y sigue `LastEvaluatedKey`
  hasta el final, con `queryAllPages` (`src/dynamodb/query-all-pages.ts`, en
  la raíz porque lo usan `organizations` y su lectura de horarios): un resumen
  con una página de menos daría un número falso.
- Las sedes de la organización se leen una vez; los miembros y los horarios de
  cada sede, en paralelo. Son `1 + 2 × sedes` consultas, todas en el índice:
  para el médico independiente, tres.
- El índice es eventualmente consistente: una sede o un horario recién
  guardados pueden tardar en contar. Se acepta, como en la lista de
  memberships.

## Ruta

| Ruta | Lambda | Policy | Lee | Escribe |
|---|---|---|---|---|
| `GET /api/organizations/{resourceId}/summary` | `GetOrganizationSummaryFunction` (`get-organization-summary`) | `{ member: true, resourceType: "ORGANIZATION", roles: ["ADMIN"] }` | La sesión y sus memberships (policy); GSI1 | — |

- Permisos: los de toda ruta privada (`SESSION_ACCESS`) y `grantIndexQuery`
  sobre GSI1. Nada sobre la tabla base: ni `GetItem` ni `CLINIC#*`.
- Los 403 y el 404 los responde la policy, antes del caso de uso: el caso de
  uso no comprueba la membership otra vez.

## Capas

- **Dominio:** nada nuevo. El conteo es una regla de la aplicación sobre
  datos que ya existen.
- **Aplicación:** `GetOrganizationSummaryUseCase` (`get-organization-summary.usecase.ts`):
  - pide los ids de las sedes de la organización;
  - por cada sede, a la vez, los usuarios con membership directa `DOCTOR` y
    los usuarios con horario;
  - un médico es un usuario que está en las dos listas de la misma sede; los
    junta en un `Set` para que quien atiende en dos sedes cuente una vez;
  - devuelve `{ clinicCount, doctorCount }`.
- **Puerto nuevo:** `ports/clinic-schedules.port.ts`, `IClinicSchedules` con
  `findScheduledUserIds(clinicId)`: los usuarios con horario en la sede. Lo
  implementa `infrastructure/persistence/dynamodb/clinic-schedules.ts` con su
  propio esquema (`ItemType`, `UserId`).
- **Infraestructura:** `OrganizationDirectory` suma
  `findClinicIds(organizationId)` y `findDirectDoctorIds(clinicId)` (las
  memberships `MEMBERSHIP` de la sede con `Role = DOCTOR`), con paginación.
- **Handlers:** `get-organization-summary.{http,handler}.ts`, como
  `list-memberships`. El 500 usa el mensaje de la spec, en `http-messages.ts`.

## Pruebas

- `test/subdomains/organizations/get-organization-summary.test.ts`: los
  criterios del caso de uso, con dobles en memoria en `test/fakes.ts`.
  - Dos sedes; sin sedes; un médico con horario; un médico en dos sedes; sin
    horario; un administrador sin `DOCTOR`; un horario en otra organización; la
    falla de lectura (500 con su mensaje, por el handler).
  - Los 403 y 404: el handler con la policy, como las pruebas del horario.
- `test/subdomains/organizations/dynamodb.test.ts`: las tres consultas, que
  filtran por `ItemType` y siguen `LastEvaluatedKey`.
- `test/subdomains/organizations/contracts.test.ts`: lo que escribe el
  `toDynamo` del horario de `doctors` (`GSI1PK`, `GSI1SK`, `ItemType`,
  `UserId`) es lo que lee `clinic-schedules.ts`.
- `test/infra/backend-stack.test.ts`: la ruta con su policy, y los permisos
  (sólo la sesión y la consulta en GSI1).
