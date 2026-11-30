# Plan: el backend por subdominio y el onboarding calculado

Spec: [spec.md](./spec.md) · Ticket: WIZ-77 · Va sobre la parte 3 de
[../session/plan.md](../session/plan.md) (#164, que no se mergea: su código entra en
la parte 3a), y reemplaza a la parte 4 de ese
plan y a todo el plan de [../onboarding/](../onboarding/), que sólo vive en las
ramas `wiz-77-*` (#167 a #174).

## Objetivo

Ordenar `backend-infra` por subdominio, sin carpeta `shared/`, y construir sobre
esa estructura las rutas de la spec: cada dominio con las suyas y el paso del
onboarding calculado en `GET /api/me`.

## Decidido por el humano el 30 de noviembre de 2026

- **El código se separa por subdominio**, en `src/subdomains/<subdominio>/`, y no
  por servicio ni por entidad.
- **No hay `shared/`:** lo que usan todos vive en la raíz de `src/`, con un nombre
  que dice para qué es.
- **No hay módulo de onboarding:** cada dominio tiene sus rutas, y lo único que
  sabe del onboarding es `users` (el paso calculado y terminar).

## Estructura final

```
backend-infra/
├── bin/backend-infra.ts       # la app de CDK
├── infra/                     # los constructs de CDK (hoy lib/*.ts)
│   ├── backend-stack.ts, api-gateway.ts, authentication.ts, dynamo.ts, …
│   └── email-templates/
├── src/                       # el código de las Lambdas (hoy lib/src/)
│   ├── authorization/         # la policy, la sesión y el envoltorio de las rutas privadas
│   ├── http/                  # api-gateway.ts y los mensajes comunes
│   ├── dynamodb/              # client.ts, conditions.ts y lost-race.ts
│   ├── idempotency/           # el pedido ya atendido (ver «La idempotencia»)
│   ├── env.ts, errors.ts, trimmed-text.ts
│   └── subdomains/
│       ├── users/             # registro, sesión, perfil, GET /api/me y terminar el onboarding
│       ├── accounts/          # la cuenta (el tenant) y su plan
│       ├── organizations/     # la organización, sus sedes y las memberships
│       └── doctors/           # el horario de cada médico en cada sede
└── test/                      # la misma forma que src/, más architecture.test.ts
```

Cada subdominio tiene las capas de `AGENTS.md`: `domain/`, `application/`,
`infrastructure/` y `handlers/`.

- **`accounts` y no `billing`:** la cuenta es el tenant, y el plan es lo único
  de cobro que existe. Cuando vuelva el cobro con Culqi se decide si se separa.
- **`doctors` es cómo atiende cada médico en una sede:** hoy el horario, y
  después lo que necesiten las citas. La membership (quién pertenece a qué sede y
  con qué rol) es de `organizations`.
- **`authorization/` está en la raíz y no es un subdominio:** la usa toda ruta
  privada, así que no puede ser de ninguno. Es el módulo `access` de #164, que ya
  no importa ningún módulo.

## Reglas de dependencia

- **Un subdominio importa su propio código y lo que está en la raíz de `src/`,
  nunca otro subdominio.** La raíz no importa ningún subdominio.
- **Cada ítem tiene un solo dueño,** el subdominio que lo escribe. Quien
  necesita leerlo declara su propio esquema de lectura, con sólo las claves y los
  atributos que usa, en un puerto (`application/ports/`). Una prueba en
  `test/<lugar>/contracts.test.ts`, que sí importa los dos lados, comprueba que lo
  que uno escribe es lo que el otro lee. Es la regla de #164, con `subdomains/`
  en lugar de módulos.
- **La única escritura cruzada es la del registro:** `users` crea la cuenta
  (`accounts`) en la misma transacción que el usuario, porque una no existe sin
  la otra. Lo hace con su propio esquema de escritura del ítem de la cuenta, y la
  prueba de contrato comprueba que `accounts` lo lee.
- **Las reglas las revisa una prueba, no este texto:** `test/architecture.test.ts`
  recorre los imports de `src/` y falla con un mensaje que dice qué import
  sobra y qué hacer en su lugar (punto 4 de «Ciclo de trabajo», #175).

## Ítems de DynamoDB

Los del plan anterior, sin cambios de claves ni de atributos, salvo los
marcados.

| Ítem | Dueño | `PK` / `SK` | Cambia |
|---|---|---|---|
| Usuario | `users` | `USER#<id>` / `!` | Deja de escribirse `OnboardingStep`. Gana `GivenName`, `FamilyName`, `Phone`, `Treatment` y `OnboardingCompletedAt`, como en el plan anterior. |
| Cuenta | `accounts` (la crea `users` al registrarse) | `ACCOUNT#<id>` / `!` | No. |
| Plan | `accounts` | `ACCOUNT#<accountId>` / `SUBSCRIPTION` | No. |
| Organización | `organizations` | `ORG#<id>` / `!` | No. |
| Sede | `organizations` | `CLINIC#<id>` / `!` | No. |
| Membership | `organizations` | `USER#<userId>` / `MEMBERSHIP#<resourceId>` | No. La lee `authorization`, con su esquema de #164. |
| Horario | `doctors` | `USER#<userId>` / `SCHEDULE#<clinicId>` | No. |
| **Pedido ya atendido (nuevo)** | `src/idempotency/` | `IDEMPOTENCY#<hash>` / `!` | `ItemType = IDEMPOTENCY`, `Response` (el cuerpo de la respuesta: sólo ids) y `DeleteAfter` (el TTL de la tabla, en segundos). Sin índices. |

### La idempotencia (aprobada por el humano el 30 de noviembre de 2026)

Antes, el paso guardado impedía crear dos organizaciones. Sin el paso, y con
varias organizaciones por cuenta, lo que hay que impedir es que **el mismo
pedido** cree dos. Se descartaron dos alternativas:
- un ítem «la organización de la cuenta», porque impone una sola organización
  por cuenta;
- un id que manda la app, porque los ids los genera el backend.

- **La clave sale del contenido y la calcula el backend:** el `SHA-256` del JSON
  canónico (claves ordenadas) de la ruta, el `accountId`, el `userId` y la
  entrada ya validada por Zod, es decir, recortada. La app no manda nada extra, y
  la regla vive en un solo lugar.
- **Se escribe en la misma transacción que la organización,** con
  `attribute_not_exists(PK) OR DeleteAfter < :now`. La segunda condición cubre
  que DynamoDB borra los ítems vencidos con hasta dos días de retraso.
- **Si la transacción falla por esa condición,** se lee el ítem con
  `ConsistentRead` y se responde su `Response` con el mismo 201. Si no se ve
  todavía (los dos pedidos chocaron en vuelo: `TransactionConflict`), responde
  409.
- **Vence a las 24 horas.**
- **No guarda datos personales:** la clave es un hash y `Response`, sólo los ids.
- **Es genérica:** vive en la raíz de `src/` y no sabe de organizaciones. Cada
  ruta le pasa su nombre, su entrada validada y la respuesta. La reusará, por
  ejemplo, reservar una cita.

## El paso calculado

- **`users/domain/onboarding-step.ts`:** una función pura que recibe lo que hace
  falta (`OnboardingCompletedAt`, los datos personales, si la cuenta tiene plan,
  si es `ADMIN` de una organización de su cuenta y si tiene horario) y devuelve
  el paso, con el orden de la tabla de la spec. La usan `GET /api/me` y terminar
  el onboarding, así que no pueden separarse.
- **De dónde sale cada dato, sin importar otros subdominios:**
  - el usuario, sus memberships y sus horarios: la lectura de la partición del
    usuario que ya hace la policy (`authorization`). Se agrega `SCHEDULE` a los
    `ItemType` que filtra, sólo para saber si existe;
  - el plan: un puerto de `users` que hace `GetItem` de
    `ACCOUNT#<accountId>` / `SUBSCRIPTION`, con su esquema de lectura y su prueba
    de contrato contra `accounts`.
- **La fila `INVITE`** no se implementa: llega con la spec de las invitaciones.

## La policy

- `RoutePolicy.onboardingStep` pasa a `onboardingCompleted: boolean`, por
  defecto `true`. La policy lo compara con `OnboardingCompletedAt` del usuario
  que ya lee.
- El 403 deja de llevar `onboardingStep`.
- `AuthorizedRequest` sigue dando `membership` (la efectiva, con la herencia) y
  `directMembership`, que es la que mira el horario para exigir `DOCTOR`.

## Rutas, Lambdas y permisos

Cada ruta tiene su Lambda y su policy, como en #164 y #165. Las de esta spec
declaran `onboardingCompleted: false`.

| Ruta | Subdominio | Policy, además | Permisos sobre la tabla, además de los de la sesión |
|---|---|---|---|
| `GET /api/me` | `users` | `confirmed: false` | `GetItem` `ACCOUNT#*` (la cuenta y el plan) |
| `PUT /api/users/me` | `users` | — | `UpdateItem` `USER#*` |
| `POST /api/users/me/onboarding/complete` | `users` | — | `GetItem` `ACCOUNT#*`, `UpdateItem` `USER#*` |
| `PUT /api/accounts/me/subscription` | `accounts` | — | `GetItem` y `PutItem` `ACCOUNT#*` |
| `POST /api/organizations` | `organizations` | — | `GetItem` `ACCOUNT#*` y `IDEMPOTENCY#*`; `PutItem` `ORG#*`, `CLINIC#*`, `USER#*` y `IDEMPOTENCY#*` |
| `GET /api/organizations` | `organizations` | — | `GetItem` `ORG#*`; `Query` de `GSI1` (las sedes de cada organización) |
| `PUT` y `GET /api/clinics/{resourceId}/doctors/me/schedule` | `doctors` | `member: true`, `resourceType: "CLINIC"` | `PutItem` (el `PUT`) o `GetItem` (el `GET`) `USER#*` |

- **Ser el dueño de la cuenta** (el plan y la organización) lo decide el caso de
  uso con `OwnerUserId` de la cuenta, que lee por su puerto: la policy no sabe de
  cuentas.
- **Las rutas con `{resourceId}`** reciben el `GetItem` de `CLINIC#*` que
  `addPrivateRoute` (de #165, en la parte 3) agrega para la herencia del rol.

## Partes

Cada parte se apila sobre la anterior con `gh stack`, se puede mergear sola sin
romper `main` y lleva su spec al día. Los tamaños son de código de producción,
sin pruebas ni docs. Los movimientos de la parte 2 son renombres.

| Parte | Qué entrega | Reusa | Tamaño estimado |
|---|---|---|---|
| 1 | Las filas 13 y 14 del PRD, esta spec y este plan. | — | sólo docs |
| 2 | **La estructura**, desde `main`: `lib/src/` → `src/`, `lib/*.ts` → `infra/`, `shared/` y lo genérico de DynamoDB (`client`, `lost-race`, `epoch-seconds`) a la raíz de `src/`, `users` → `src/subdomains/users/`, `test/architecture.test.ts` y el mapa de `AGENTS.md`. Sin cambios de comportamiento: las Lambdas conservan sus ids. `accounts` y `src/authorization/` nacen en la parte que los usa por primera vez. | — | ~70 líneas, más los renombres |
| 3a | **`src/authorization/`:** la policy y la lectura de la sesión, con `onboardingCompleted` en lugar del paso. Sale la lectura de la sesión que hoy tiene `users` (#162). | la policy de #164 | ~350 |
| 3b | **El autorizador, `addPrivateRoute` y `GET /api/me`** con el paso calculado; el registro deja de escribir `OnboardingStep`. | el autorizador y `/api/me` de #165 | ~300 |
| 4 | **`PUT /api/users/me`**, con los value objects de nombre, celular y tratamiento. | #167 y #168 | ~250 |
| 5 | **`PUT /api/accounts/me/subscription`**. | #170 | ~170 |
| 6 | **Los ítems de `organizations`** (la organización, la sede y las memberships), la idempotencia de `src/idempotency/` y `POST /api/organizations`. | #171 y #172 | ~380 |
| 7 | **`GET /api/organizations`**: las organizaciones salen de las memberships `ORGANIZATION` de la partición del usuario, que la policy ya lee. | — | ~120 |
| 8 | **El horario:** el value object, el ítem y las dos rutas de `doctors`. | #173 y #174 | ~280 |
| 9 | **`POST /api/users/me/onboarding/complete`**. | — | ~110 |

- **Orden de despliegue:** el de las partes. Cada push a `main` despliega a
  staging, y ninguna parte necesita a otra desplegada antes.
- **Las partes 4 a 9** sólo dependen de la 3b. Se apilan en orden porque todas
  tocan `infra/backend-stack.ts` y `test/fakes.ts`.
- **Al abrir la parte 3a,** #164, #165 y #167 a #174 se cierran con un comentario que
  dice qué parte reemplaza a cada uno. Sus ramas se borran a mano: desde las
  sesiones de Claude no se pueden borrar ramas.

## Riesgos aceptados del plan

- **La parte 2 mueve casi todos los archivos.** Cualquier PR abierto sobre
  `backend-infra` en ese momento choca con ella. Hoy los únicos son los de este
  stack y #175, que sólo toca `AGENTS.md` y `CLAUDE.md`: se rebasa sobre la
  parte 2.
- **El bundling con esbuild no lo prueba `pnpm test`.** La parte 2 cambia la
  entrada de cada Lambda (`src/subdomains/<subdominio>/handlers/<nombre>.handler.ts`).
  Se verifica con el despliegue a staging de esa parte, antes de seguir.
- **La parte 6 roza las 400 líneas.** Si las pasa, la idempotencia sale en su
  propia parte, antes de la organización.
