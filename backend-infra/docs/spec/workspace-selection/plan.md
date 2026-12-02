# Plan: elegir dónde entrar

Cómo se implementa [la spec](./spec.md). Todo vive en el subdominio
`organizations`, dueño de las organizaciones, las sedes, las memberships y,
desde ahora, del nombre de cada organización.

## DynamoDB

| Ítem | `PK` | `SK` | Atributos | Lo escribe |
|---|---|---|---|---|
| Nombre de una organización (nuevo) | `ACCOUNT#<accountId>` | `ORG_NAME#<nombre normalizado>` | `ItemType = ORGANIZATION_NAME`, `OrganizationId`, `Name` | `POST /api/organizations` y `POST /api/accounts/me/organizations`, en la misma transacción que la organización, con `attribute_not_exists(PK)` |

- La clave sale de `organizationNameSk` en `src/dynamodb/keys.ts`, y el nombre
  normalizado de `normalizeOrganizationName`
  (`domain/organization-name.ts`): sin las marcas que se combinan con una letra
  (tildes, diéresis), salvo la de la ñ («Peña» y «Pena» son distintos),
  minúsculas y un solo espacio entre palabras.
- Va en la partición de la cuenta, junto a la cuenta y su plan: la condición
  de la transacción es la regla del nombre único.
- Sin índices nuevos. «¿La cuenta ya tiene organizaciones?» usa GSI1
  (`ACCOUNT#<id>` / `begins_with ORG#`, `Limit 1`), que ya indexa las
  organizaciones por cuenta.

- **Riesgo aceptado:** IAM sólo acota por partición (`LeadingKeys`), así que
  las dos Lambdas que escriben el nombre pueden escribir en toda la partición
  `ACCOUNT#*`, donde también están la cuenta y su plan. Lo frena la condición
  `attribute_not_exists(PK)` de cada `Put`, y `SetSubscriptionFunction` ya
  tenía ese permiso. La clave en la partición de la cuenta la acordó el humano.

## Rutas

| Ruta | Lambda | Policy | Lee | Escribe |
|---|---|---|---|---|
| `GET /api/users/me/memberships` | `ListMembershipsFunction` (`list-memberships`) | `{}` | La sesión y sus memberships (policy); `ORG#*` y sus sedes por GSI1; `CLINIC#*` de las sedes sueltas | — |
| `POST /api/accounts/me/organizations` | `CreateAccountOrganizationFunction` (`create-account-organization`) | `{}` | La sesión (policy); `ACCOUNT#*` (dueño); GSI1 (si ya tiene organizaciones) | `ORG#*`, `USER#*` (membership `ADMIN`), `ACCOUNT#*` (nombre) |
| `POST /api/organizations` (cambia) | `CreateOrganizationFunction` | sin cambios | sin cambios | suma `ACCOUNT#*` (nombre) |

- `ListMembershipsFunction` lee `CLINIC#*` aunque su ruta no es de una sede: la
  prueba de síntesis que exige `CLINIC#*` sólo en rutas de sede la lista como
  excepción, con su porqué.

## Capas

- **Dominio:** `createAccountOrganization` (la organización vacía y su `ADMIN`)
  en `organization.entity.ts`; `normalizeOrganizationName`.
- **Aplicación:**
  - `ListMembershipsUseCase`: recibe las memberships que ya leyó la policy;
    pide las organizaciones con sus sedes, las sedes sueltas y los nombres de
    sus organizaciones; calcula el rol efectivo con el mismo orden que la
    policy (`ADMIN` > `DOCTOR` > `USER`) y `attends` (membership directa
    `DOCTOR`); ordena por nombre con `localeCompare` en español, sin
    distinguir mayúsculas.
  - `CreateAccountOrganizationUseCase`: `ADMIN` de una organización de la
    cuenta (de las memberships de la policy, sin leer nada más) o dueño sin
    organizaciones; crea y traduce `name-taken`. La rama del dueño sin
    organizaciones hoy no se alcanza (la ruta exige el onboarding terminado, y
    terminarlo exige una organización); se mantiene porque es la regla del api
    de Railway y vale si algún día se borran organizaciones.
  - `ListMembershipsUseCase` sólo usa las memberships de la cuenta de la
    sesión, y lee las sedes directas a la vez que las organizaciones: una sede
    que el índice todavía no devuelve se agrega a su organización si la
    persona es miembro de ella, en vez de salir suelta.
  - `CreateOrganizationUseCase` suma el resultado `name-taken`.
- **Infraestructura:**
  - `OrganizationRepository.createOwnerOrganization` suma el ítem del nombre
    antes del registro del pedido, que sigue último. Si la transacción se
    cancela, se mira primero el registro (`repeated`), después el nombre
    (`name-taken`) y si no, `in-flight`.
  - `OrganizationRepository.createAccountOrganization`: organización,
    membership y nombre en una transacción; `ConditionalCheckFailed` o
    `TransactionConflict` en el nombre (un doble clic) es `name-taken`, y el
    resto se propaga (500).
  - `OrganizationDirectory` suma `findClinics`, `findOrganizationNames` (con
    lectura consistente) y `hasOrganizations`.
- **Handlers:** `list-memberships.{http,handler}.ts` y
  `create-account-organization.{http,handler}.ts`, como los de
  `list-organizations` y `create-organization`.

## Pruebas

- `test/subdomains/organizations/list-memberships.test.ts` y
  `create-account-organization.test.ts`: un test por criterio de la spec.
- `create-organization.test.ts`: el 409 por nombre del onboarding y el pedido
  con otro nombre; el pedido idéntico repetido ya tenía su prueba.
- `dynamodb.test.ts`: las transacciones, el orden de los motivos de
  cancelación y las lecturas nuevas del directorio.
- `test/infra/backend-stack.test.ts`: las rutas y los permisos nuevos.
