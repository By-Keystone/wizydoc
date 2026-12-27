# backend-infra/AGENTS.md

Backend serverless de WizyDoc en AWS: la infraestructura con CDK y el código de
las Lambdas, los dos en TypeScript. Reemplaza al api de Railway endpoint por
endpoint (proyecto de Linear «Serverless migration - AWS»); `api/` sigue
intacto hasta el corte. Las reglas del `AGENTS.md` de la raíz siguen valiendo.

## Spec-driven

- Todo endpoint nuevo o cambio de comportamiento empieza por su spec en
  `docs/spec/<slug>/spec.md`, que se aprueba antes de escribir el código. La
  spec y su implementación pueden ir en el mismo PR.
- `spec.md` dice **qué** cambia: el ticket de Linear, el comportamiento, la
  ruta con su entrada y sus respuestas, lo que queda fuera de alcance y los
  criterios de aceptación.
- `plan.md` dice **cómo**: capas, archivos, claves de DynamoDB, permisos e
  infraestructura. Se escribe después de aprobar la spec.
- Una spec describe un cambio y no se edita después del merge. Si el
  comportamiento vuelve a cambiar, va en una spec nueva que cita a la anterior.
- Los criterios de aceptación son una lista, sin códigos. Cada uno tiene al
  menos una prueba que lo verifica, con un nombre que describe lo mismo que el
  criterio.
- El reviewer revisa el diff contra la spec de su ticket.

## Estructura

- `bin/`: la app de CDK. `infra/`: sus constructs.
  - `infra/rate-limits.ts`: los límites por IP, con AWS WAF delante de la
    etapa. La IP del paciente llega en `x-real-ip`, porque platform llama desde
    su servidor.
- `src/`: el código de las Lambdas.
  - `src/subdomains/<subdominio>/`: cada subdominio del negocio (`users`,
    `accounts`, `organizations`, `doctors` y `appointments`), por capas.
    Las dependencias apuntan hacia el dominio.
    - `domain/`: entidades con su fábrica, value objects (esquemas de Zod con
      marca) y contratos de repositorio. Sin AWS.
    - `application/`: casos de uso (`<acción>.usecase.ts`, con su esquema de
      entrada) y `ports/` para los servicios externos.
    - `infrastructure/`: las implementaciones con DynamoDB, Cognito y SES.
    - `handlers/`: las Lambdas. Arman las piezas y traducen HTTP, sin lógica
      de negocio.
  - La raíz de `src/`: lo que usan todos, cada cosa con un nombre que dice
    para qué es. No hay carpeta `shared/`.
    - `authorization/`: la sesión y la policy de las rutas privadas, por capas
      (ver «Rutas privadas»).
    - `idempotency/`: la clave y el ítem que evitan crear dos veces lo mismo.
    - `http/`, `dynamodb/`, `env.ts`, `errors.ts` y `trimmed-text.ts`.
    - `clinic-time.ts`: la hora de pared de la sede y el mes de Lima. Nunca
      la zona del servidor.
    - `specialties.ts`: la lista fija de especialidades de WizyDoc
      (`docs/spec/doctor-specialties`).
    - `phone.ts`: el celular de una persona, de Sudamérica y en E.164
      (`docs/spec/phone-south-america`).
- **Un subdominio importa su propio código y la raíz de `src/`, nunca otro
  subdominio, y la raíz no importa ningún subdominio.** Cada ítem de la tabla
  tiene un dueño, el subdominio que lo escribe. Quien necesita leerlo declara
  su propio esquema, con sólo los atributos que usa, en un puerto, y una prueba
  de contrato (`contracts.test.ts`, junto a las pruebas de quien lee) comprueba
  que lo que uno escribe es lo que el otro lee. La excepción es un pedido que
  tiene que escribir en una sola transacción ítems de dos subdominios: el
  usuario invitado y su invitación los escriben `users` y `organizations`
  (`docs/spec/user-invitations/plan.md`). Cada uno declara su esquema, y hay
  una prueba de contrato por cada escritor. Las reglas las revisa
  `test/architecture.test.ts`.
- `test/`: la misma forma que `src/` (`test/subdomains/<subdominio>/`,
  `test/authorization/`, `test/idempotency/`), más `test/infra/` con las
  pruebas de síntesis de CDK. Los casos de uso se prueban con dobles en
  memoria, que viven en `test/fakes.ts`.

## DynamoDB

- Una sola tabla on-demand, con `PK` y `SK` de texto y dos índices globales
  genéricos, `GSI1` y `GSI2`. Sin índices locales.
- Las claves llevan el prefijo de su entidad (`USER#<ulid>`,
  `USER_EMAIL#<correo>`, `COGNITO#<sub>`). Un ítem sin otra clave de orden usa
  `SK = "!"` (`NO_SORT_KEY`).
- **Todas las claves y los índices se arman con `src/dynamodb/keys.ts`**, el
  catálogo de los patrones de acceso de la tabla: quien escribe un ítem y quien
  lo lee usan la misma función. Un ítem o un índice nuevo empieza por agregar
  su clave ahí. Los atributos no van en el catálogo: los declara cada dueño.
- Todo ítem lleva `ItemType` con su tipo (`USER`, `SIGN_UP_CODE`…), y
  quien lee de un índice genérico revisa `ItemType` antes de mapear.
- Los ids son ULID. El backend genera los ids; nunca los recibe del cliente.
- Lo que vence se borra solo con el TTL de la tabla: el atributo `DeleteAfter`,
  en segundos epoch (`src/dynamodb/epoch-seconds.ts`).
- **Crear algo que no se puede repetir es idempotente por contenido:** la
  transacción suma, al final, el ítem `IDEMPOTENCY#<hash>` de
  `src/idempotency/`, con el hash de la ruta, la cuenta, el usuario y la
  entrada, que vence a las 24 horas. El mismo pedido dentro de ese plazo no
  crea nada: si el primero ya terminó, responde lo mismo que entonces; si
  todavía está en curso, 409.
- **Reservar una cita es la excepción:** no lleva registro del pedido, porque
  el horario tomado ya impide repetirla
  (`docs/spec/appointments-model/plan.md`). Un doble envío recibe «horario
  tomado».

## Cognito

- Sólo autentica. El backend crea a los usuarios con `AdminCreateUser`
  (`MessageAction: SUPPRESS`) y `AdminSetUserPassword`, y Cognito no manda
  correos. La confirmación del correo es un dato nuestro (`confirmed`).
- A un usuario se le identifica por el `sub` del token, nunca por el correo:
  el correo de Cognito lo puede cambiar el propio usuario.
- El paso del onboarding no se guarda: se calcula de los datos del usuario y
  de su cuenta (`onboardingStepOf`). Sólo se guarda cuándo lo terminó.

## Rutas privadas

- Se crean con `addPrivateRoute` (`infra/api-gateway.ts`): exigen la clave de
  platform (`x-api-key`) y el ID token de Cognito en `Authorization`, sin
  `Bearer`, que valida un autorizador del gateway. Sin token válido, el
  gateway responde 401 sin invocar la Lambda.
- Cada ruta declara su `RoutePolicy` (`confirmed`, `onboardingCompleted`, que
  por defecto es `true`, `member`, `resourceType` y `roles`), y su handler pasa
  por `handlePrivateRoute` (`src/authorization/handlers/private-route.ts`).
  Una ruta sin policy no se puede crear: lo revisan las pruebas de síntesis.
- El `sub` sale sólo de los claims del autorizador, nunca del cuerpo ni de un
  parámetro. La policy lee el usuario y sus memberships de DynamoDB en cada
  pedido, sin caché.
- En una sede vale también el rol que la persona tiene en su organización.
  Sin membership sobre el recurso responde 404, no 403, para no revelar qué
  existe en otras cuentas.

## Ciclo de trabajo

Este archivo es el mapa: dice dónde está cada cosa y qué no se negocia. El
detalle vive en `docs/spec/<slug>/` y en el código, y lo que se puede comprobar
lo comprueban las herramientas, no este texto.

1. **Lo ambiguo se resuelve en la spec.** Si no responde algo que cambia el
   comportamiento, se pregunta al humano antes del código. Las decisiones
   técnicas (capas, archivos, permisos) las toma quien implementa, salvo los
   ítems y los índices nuevos de DynamoDB: se acuerdan con el humano, y su
   clave entra primero en `src/dynamodb/keys.ts`.
2. **Después de cada cambio, los tres sensores**, hasta que pasan los tres:

   ```bash
   pnpm typecheck   # tipos
   pnpm check       # formato y lint de Biome; `pnpm format` arregla el formato
   pnpm test        # síntesis de CDK, casos de uso, criterios y arquitectura
   ```

   `pnpm test` sintetiza el stack con props de prueba, sin `.env`, sin
   credenciales y sin empaquetar las Lambdas: prueba la infraestructura sin
   desplegar, pero no el bundling con esbuild. También corre
   `test/architecture.test.ts` (quién importa a quién) y las pruebas de
   contrato entre subdominios (`contracts.test.ts`). Un sensor en rojo se arregla en
   la causa; no se apaga con `biome-ignore`, `@ts-expect-error` o `skip` para
   que pase.
3. **Al terminar, el informe:** qué sensores corriste y su resultado, y qué
   quedó sin verificar (el bundling, un despliegue). Con uno en rojo, no está
   terminado.
4. **Un error que se repite pide un sensor, no un párrafo.** Si una regla se
   rompe dos veces, se vuelve una prueba en `test/` o una regla de Biome, con
   un mensaje que diga cómo corregirla, como hace `test/architecture.test.ts`
   con las dependencias entre subdominios.
5. **El mapa no miente.** Si un cambio deja falso algo de este archivo, se
   corrige en el mismo PR.

Commits y títulos de PR en inglés, con Conventional Commits y el scope
`backend-infra` (`feat(backend-infra): …`).

`pnpm cdk …` carga `.env` con `dotenv-cli`. Para crearlo, copia `.env.example`.
En GitHub Actions las variables llegan del entorno; dotenv no pisa las que ya
existen, y si `.env` no está, el comando corre igual.

## Despliegue

- Publicar un release `backend-infra-*` corre
  `.github/workflows/backend-infra-production-deployment.yml`:
  - instala con el lockfile;
  - corre `typecheck`, `check` y `test`, y si alguno falla no despliega;
  - hace `cdk bootstrap`, que crea o actualiza el stack `CDKToolkit`;
  - hace `cdk deploy` en `us-east-2`.
- Cada push a `main` que toca `backend-infra/` corre
  `.github/workflows/backend-infra-staging-deployment.yml`, con los mismos
  pasos y sin aprobación, en la cuenta de staging.
- Cada workflow usa su entorno de GitHub, `wizydoc/production` o
  `wizydoc/staging`, y entra a AWS por OIDC con el rol de
  `AWS_DEPLOY_ROLE_ARN` de ese entorno. Cada cuenta tiene su rol, y no hay
  claves de AWS guardadas en GitHub.
- La preparación se hace una vez por cuenta, y la hace el humano:
  1. En IAM, el proveedor OIDC `token.actions.githubusercontent.com`
     (audiencia `sts.amazonaws.com`) y un rol que confíe sólo en el `sub` de
     su entorno:
     `repo:By-Keystone@268437219/wizydoc@1193274675:environment:wizydoc/production`
     en producción, y el mismo con `wizydoc/staging` en staging. El repo usa
     el `sub` inmutable de GitHub, con los ID de la organización y del repo:
     con `repo:By-Keystone/wizydoc:…`, STS rechaza el token.
  2. El rol tiene `AdministratorAccess`, porque el bootstrap crea roles de IAM
     y el bucket de assets con sus credenciales. No es más poder del que da
     `cdk deploy`: CloudFormation despliega con el rol de ejecución del
     bootstrap, que es administrador.
  3. En el entorno de GitHub de cada cuenta, las variables
     `AWS_DEPLOY_ROLE_ARN`, `HOSTED_ZONE_ID`, `DOMAIN`, `API_SUBDOMAIN`,
     `FRONTEND_URL`, `EMAIL_FROM` y `TERMS_ACCEPTANCE_REQUIRED`. La zona de
     `HOSTED_ZONE_ID` tiene que estar en esa cuenta, y el dominio de
     `EMAIL_FROM`, verificado en su SES.

## Prohibido sin confirmación explícita

- `cdk deploy`, `cdk bootstrap` o `cdk destroy` contra una cuenta real.
- Lo que ya prohíbe el `AGENTS.md` de la raíz.
