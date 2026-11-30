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
- `src/`: el código de las Lambdas.
  - `src/subdomains/<subdominio>/`: cada subdominio del negocio (`users`, y
    los que vengan: `accounts`, `organizations`, `doctors`), por capas. Las
    dependencias apuntan hacia el dominio.
    - `domain/`: entidades con su fábrica, value objects (esquemas de Zod con
      marca) y contratos de repositorio. Sin AWS.
    - `application/`: casos de uso (`<acción>.usecase.ts`, con su esquema de
      entrada) y `ports/` para los servicios externos.
    - `infrastructure/`: las implementaciones con DynamoDB, Cognito y SES.
    - `handlers/`: las Lambdas. Arman las piezas y traducen HTTP, sin lógica
      de negocio.
  - La raíz de `src/` (`http/`, `dynamodb/`, `env.ts`, `errors.ts`): lo que
    usan todos, cada cosa con un nombre que dice para qué es. No hay carpeta
    `shared/`.
- **Un subdominio importa su propio código y la raíz de `src/`, nunca otro
  subdominio, y la raíz no importa ningún subdominio.** Cada ítem de la tabla
  tiene un dueño, el subdominio que lo escribe. Quien necesita leerlo declara
  su propio esquema, con sólo los atributos que usa, en un puerto, y una prueba
  de contrato (`contracts.test.ts`, junto a las pruebas de quien lee) comprueba
  que lo que uno escribe es lo que el otro lee. Las reglas las revisa
  `test/architecture.test.ts`.
- `test/`: la misma forma que `src/` (`test/subdomains/<subdominio>/`), más
  `test/infra/` con las pruebas de síntesis de CDK. Los casos de uso se prueban
  con dobles en memoria.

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
- Los ids son ULID.

## Cognito

- Sólo autentica. El backend crea a los usuarios con `AdminCreateUser`
  (`MessageAction: SUPPRESS`) y `AdminSetUserPassword`, y Cognito no manda
  correos. La confirmación del correo es un dato nuestro (`confirmed`).
- A un usuario se le identifica por el `sub` del token, nunca por el correo:
  el correo de Cognito lo puede cambiar el propio usuario.

## Comandos

```bash
pnpm typecheck   # ← obligatorio antes de dar algo por terminado
pnpm check       # ← obligatorio antes de dar algo por terminado
pnpm test        # pruebas de síntesis, de casos de uso y de criterios
```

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
