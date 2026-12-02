# Elegir dónde entrar: las memberships y crear una organización

- **Ticket:** pendiente de crear en Linear (proyecto «Serverless migration -
  AWS»), junto con la migración de «Elige dónde entrar» en platform.
- **Reemplaza en backend-infra** a dos rutas del api de Railway que usa
  `/account/{accountId}/select` y el guard de cada pantalla del panel:
  `GET /user/me/memberships` y `POST /organization`.
- **Cambia a la [spec del onboarding por subdominio](../onboarding-by-subdomain/spec.md):**
  `POST /api/organizations` también responde 409 si la cuenta ya tiene una
  organización con ese nombre. Esa spec no se edita.
- **Decidido por el humano el 2 de diciembre de 2026:**
  - crear una organización usa una ruta nueva, `POST /api/accounts/me/organizations`,
    y la del onboarding queda como está;
  - el nombre de la organización no se repite dentro de la cuenta, con un ítem
    nuevo en la tabla.

## Qué cambia

| Hoy (api de Railway) | Con esta spec (backend-infra) |
|---|---|
| `GET /user/me/memberships`: las organizaciones y sedes de la persona, con su rol. | `GET /api/users/me/memberships`, con lo mismo y si la persona atiende en cada sede. |
| `POST /organization` `{ name }`: una organización vacía, con quien la crea como `ADMIN`. | `POST /api/accounts/me/organizations` `{ name }`, con las mismas reglas. |
| El nombre no se repite en la cuenta (restricción única de Postgres, exacta). | El nombre no se repite en la cuenta sin importar mayúsculas ni espacios de más. |

## `GET /api/users/me/memberships`: dónde puedes entrar

Las organizaciones y sedes de la cuenta donde la persona es miembro, agrupadas
por organización. La usan «Elige dónde entrar» y el guard del panel, que busca
en ella el recurso de la URL.

- Ruta privada: exige la sesión, el correo confirmado y el onboarding
  terminado.
- Una organización aparece si la persona es miembro de ella o de alguna de sus
  sedes.
- **Miembro de la organización:** aparecen todas sus sedes, con el rol de la
  organización (`INHERITED_FROM_ORG`), salvo que en una sede tenga un rol
  directo más alto, que es el que vale (`DIRECT`). Es la misma regla de la
  policy (`ADMIN` > `DOCTOR` > `USER`).
- **Miembro sólo de una sede:** aparecen sólo esas sedes, con su rol directo,
  y la organización sin rol (`role: null`).
- `attends` dice si la persona atiende en la sede: tiene ahí una membership
  directa con rol `DOCTOR`. El dueño que hizo el onboarding es `ADMIN` de la
  organización y `DOCTOR` directo de su sede, así que su sede sale con
  `role: "ADMIN"`, `accessVia: "INHERITED_FROM_ORG"` y `attends: true`.
- Orden: las organizaciones por nombre y, dentro de cada una, las sedes por
  nombre, sin importar mayúsculas.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | Siempre; la lista puede estar vacía. | `{ "organizations": [{ "id", "name", "role", "clinics": [{ "id", "name", "address", "role", "accessVia", "attends" }] }] }` |
| 401 | Sin sesión válida (lo responde el gateway). | — |
| 403 | Onboarding sin terminar, con el paso que falta (lo responde la policy). | `{ "message", "onboardingStep" }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos cargar tus consultorios. Intenta de nuevo." }` |

## `POST /api/accounts/me/organizations`: crear una organización

Crea una organización vacía en la cuenta de la sesión, sin sedes, con quien la
crea como `ADMIN`. Cuerpo: `{ "name" }`.

- **Quién puede:** el dueño de la cuenta si la cuenta todavía no tiene
  organizaciones, o un `ADMIN` de alguna organización de la cuenta. Las mismas
  reglas que el api de Railway.
- **El nombre** se recorta, es obligatorio y tiene hasta 100 caracteres. No se
  repite dentro de la cuenta: dos nombres son el mismo si coinciden sin
  importar mayúsculas, tildes ni espacios de más («Clínica  Larco» y «clinica
  larco» son el mismo). Se guarda como lo escribió, recortado.
- Las sedes no se crean aquí: siguen el límite de sedes del plan, que es otra
  ruta.
- No es idempotente por contenido: repetir el mismo pedido choca con el nombre
  y responde 409, sin crear otra.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 201 | Se creó. | `{ "organizationId" }` |
| 400 | Sin nombre, o con más de 100 caracteres. | `{ "message": "Escribe el nombre de la organización." }` o `{ "message": "El nombre de la organización no puede tener más de 100 caracteres." }` |
| 401 | Sin sesión válida (lo responde el gateway). | — |
| 403 | Ni dueño sin organizaciones ni `ADMIN` de una organización de la cuenta. | `{ "message": "Sólo un administrador puede crear organizaciones." }` |
| 409 | La cuenta ya tiene una organización con ese nombre. | `{ "message": "Ya tienes una organización con ese nombre." }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos crear la organización. Intenta de nuevo." }` |

## `POST /api/organizations` (onboarding): el nombre tampoco se repite

- Crear el consultorio del onboarding guarda también el nombre de la
  organización, para que después no se pueda crear otra con el mismo nombre.
- Si la cuenta ya tiene una organización con ese nombre, responde 409
  «Ya tienes una organización con ese nombre.». Un pedido idéntico al que ya se
  atendió sigue respondiendo lo mismo que la primera vez: la idempotencia se
  revisa antes que el nombre.

## Fuera de alcance

- Crear, renombrar o borrar sedes, y renombrar o borrar organizaciones.
- Las invitaciones y los miembros de una organización.
- Las organizaciones creadas antes de esta spec no tienen su nombre guardado:
  producción no tiene datos y staging es de prueba, así que no se migran.
- Platform: va en su propio plan.

## Riesgos aceptados

- **Un índice global no se lee de forma consistente:** una sede recién creada
  puede tardar unos milisegundos en aparecer en la lista, como en
  `GET /api/organizations`.
- **Leer las memberships cuesta una lectura por organización y por sede
  suelta**, en paralelo. Una cuenta del foco (médico independiente) tiene una
  organización con una sede.

## Criterios de aceptación

- Un miembro de una organización ve la organización con su rol y todas sus
  sedes con ese rol heredado.
- En una sede donde tiene un rol directo más alto que el de su organización,
  ve el rol directo.
- El dueño que terminó el onboarding ve su sede con rol `ADMIN` heredado y
  `attends` en verdadero.
- Un miembro sólo de una sede ve esa sede, con su rol directo, y la
  organización con rol nulo, sin las otras sedes de la organización.
- La lista sale ordenada por nombre, organizaciones y sedes.
- Sin memberships, la lista está vacía.
- Si falla la lectura, responde 500 con su mensaje.
- Un `ADMIN` de una organización crea otra, queda como su `ADMIN` y responde
  201 con su id.
- El dueño de una cuenta sin organizaciones crea una.
- Quien no es `ADMIN` de ninguna organización, ni dueño sin organizaciones,
  recibe 403 y no se crea nada.
- Un nombre vacío o de más de 100 caracteres responde 400.
- Un nombre que ya existe en la cuenta, aunque cambien mayúsculas, tildes o
  espacios, responde 409 y no se crea nada.
- El mismo nombre en otra cuenta sí se puede usar.
- El consultorio del onboarding con un nombre que ya existe en la cuenta
  responde 409.
- Repetir el pedido idéntico del onboarding sigue respondiendo lo mismo que la
  primera vez.
