# Onboarding por subdominio: el paso se calcula y cada dominio tiene sus rutas

- **Ticket:** [WIZ-77](https://linear.app/wizydoc/issue/WIZ-77/onboarding-asks-for-the-personal-data),
  subticket de [WIZ-71 · Migrate authentication endpoints](https://linear.app/wizydoc/issue/WIZ-71/migrate-authentication-endpoints).
- **Producto:** `docs/features/onboarding-por-pasos/prd.md`, con las filas 13 y
  14 de su sección 14, que el humano decidió el 30 de noviembre de 2026.
- **Reemplaza a la [spec del onboarding](../onboarding/spec.md)** (#160), que no
  se edita. Sus cuatro rutas `/api/onboarding/*` nunca se desplegaron: sus PRs
  (#167 a #174) se cierran sin mergear, así que no hay que mantener rutas viejas
  mientras platform cambia.
- **Cambia a la [spec de la sesión](../session/spec.md):** la `policy()` ya no
  declara un paso del onboarding, sino si exige haberlo terminado, y
  `OnboardingStep` deja de guardarse. Esa spec no se edita.
- **Decidido por el humano el 30 de noviembre de 2026:**
  - el paso del onboarding se calcula de los datos de la persona; sólo se
    guarda cuándo lo terminó;
  - no hay rutas «del onboarding»: cada dominio expone las suyas, que sirven
    igual durante el onboarding y después;
  - «Invitar» vuelve como paso opcional entre «Tu consultorio» y «Tu horario».
    Las invitaciones no existen todavía en `backend-infra`: esta spec deja el
    paso definido y fuera de alcance su ruta.

## Qué cambia

1. **El paso en que va cada persona se calcula** en `GET /api/me`, a partir de
   lo que ya guardó, con los mismos valores de hoy (`PERSONAL_DATA`, `PLAN`,
   `CLINIC`, `SCHEDULE` y `COMPLETED`). El único dato del onboarding que se
   guarda es `OnboardingCompletedAt`.
2. **Cada paso usa una ruta de su dominio:** el perfil del usuario, el plan de
   la cuenta, la organización y el horario del médico. Ninguna exige un paso;
   cada una exige sólo lo que necesita para no dejar datos rotos.
3. **Terminar el onboarding es una ruta propia** del usuario, que comprueba que
   estén los pasos obligatorios.
4. **El backend no obliga al orden de los pasos:** lo da la app. Crear la sede
   antes de elegir el plan, por ejemplo, no rompe ningún dato.

## Diferencias con la spec anterior

| Spec del onboarding (#160) | Con esta spec |
|---|---|
| `OnboardingStep` se guarda y cada escritura lo avanza en la misma transacción. | Se calcula; sólo se guarda `OnboardingCompletedAt`. |
| Cuatro rutas `/api/onboarding/*`, cada una usable sólo en su paso. | Rutas de cada dominio, usables en cualquier momento. |
| Una ruta fuera de su paso responde 403 con el paso. | No hay 403 por paso. La `policy()` responde 403 sólo si la ruta exige el onboarding terminado. |
| Omitir el horario es `PUT /api/onboarding/schedule` con `skip: true`. | Omitirlo es terminar sin guardar horario. |
| Crear el consultorio dos veces lo impide el paso; responde 409. | El mismo pedido repetido no crea dos: el backend lo reconoce por su contenido y responde lo mismo que la primera vez. Una cuenta puede tener varias organizaciones. |
| Invitar está fuera del onboarding. | Es un paso opcional, sin ruta todavía. |

## El paso calculado

`GET /api/me` responde `onboardingStep` con la primera fila que se cumple:

| Si… | `onboardingStep` |
|---|---|
| Tiene `OnboardingCompletedAt`. | `COMPLETED` |
| Le falta el nombre, el apellido o el celular. | `PERSONAL_DATA` |
| Su cuenta no tiene plan. | `PLAN` |
| No es `ADMIN` de una organización de su cuenta. | `CLINIC` |
| (Cuando existan las invitaciones) su organización no tiene invitaciones y él no tiene horario. | `INVITE` |
| En cualquier otro caso. | `SCHEDULE` |

- **`COMPLETED` va primero:** una vez terminado, el onboarding no vuelve aunque
  después cambien los datos.
- **«Lo hago después» en el horario** es llamar a la ruta de terminar sin haber
  guardado horario. Cerrar la app no lo omite: sin `OnboardingCompletedAt`,
  vuelve a `SCHEDULE`, como pide la fila 12 del PRD.
- **Si guardó el horario y no llegó a terminar,** vuelve a `SCHEDULE` y no a
  `INVITE`: la app muestra el horario guardado y sólo falta continuar.
- **El paso es del dueño de la cuenta.** Las personas invitadas no hacen el
  onboarding (fuera de alcance).

## Rutas

Todas exigen la clave de platform y el ID token, y declaran su `policy()`. Si
el cuerpo no es un objeto JSON, responden 400 con «La solicitud no es válida.».
Las de esta spec no exigen haber terminado el onboarding. Si falla DynamoDB,
responden 500 con el mensaje de cada una.

### `GET /api/me`: el usuario de la sesión (cambia)

El cuerpo es el de la spec de la sesión. Cambia de dónde sale `onboardingStep`:
se calcula como dice «El paso calculado», en lugar de leerse del usuario.

### `PUT /api/users/me`: tus datos

Guarda el nombre, el apellido, el celular y el tratamiento del usuario de la
sesión. Las reglas y los mensajes de cada campo son los de la spec anterior
(`givenName`, `familyName`, `phone` con `+51` y `treatment`). Sin `treatment`, se
guarda `null`.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | Se guardaron los datos. | `{ "givenName", "familyName", "phone", "treatment" }` |
| 400 | La entrada es inválida. | `{ "message": "<primer error>" }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos guardar tus datos. Intenta de nuevo." }` |

### `PUT /api/accounts/me/subscription`: tu plan

Guarda el plan de la cuenta del usuario. Sólo el dueño de la cuenta.

- La primera vez crea el plan (`ACCOUNT#<id>`, `SK "SUBSCRIPTION"`), con
  `CreatedAt` y su índice por plan, como en la spec anterior.
- Si la cuenta ya tiene ese plan, responde 200 sin cambiar nada. Cambiar de
  plan está fuera de alcance; en la beta, la validación ya lo impide.

| Campo | Regla | Mensaje si falla |
|---|---|---|
| `plan` | `FREE`, `CONSULTORIO`, `CLINICA` o `RED`. Durante la beta sólo se acepta `FREE`. | Elige un plan. / Durante la beta, todas las cuentas empiezan en Gratis. |

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | El plan quedó guardado. | `{ "plan" }` |
| 400 | La entrada es inválida, o el plan no es `FREE` durante la beta. | `{ "message": "<primer error>" }` |
| 403 | No es el dueño de la cuenta. | `{ "message": "No tienes permiso para hacer esto." }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos guardar tu plan. Intenta de nuevo." }` |

### `POST /api/organizations`: tu consultorio

Crea una organización de la cuenta con su primera sede. Sólo el dueño de la
cuenta. Los ids los genera el backend. En una transacción crea lo mismo que la
spec anterior: la organización y la sede, con el mismo nombre y la dirección en
la sede; la membership `ADMIN` del usuario sobre la organización, y la
membership `DOCTOR` sobre la sede con `Specialties` igual a la especialidad que
escribió. No cambia ningún dato del usuario.

Los campos `name`, `address` y `specialty`, sus reglas y sus mensajes son los de
la spec anterior.

**Un pedido repetido no crea dos organizaciones.** Si el mismo usuario manda los
mismos datos (ya recortados) dentro de las 24 horas siguientes, el backend no
crea nada y responde el mismo 201, con los mismos ids. Así, un doble clic, un
reintento por mala conexión o dos pestañas dejan una sola organización. La app
no manda nada extra: el backend reconoce el pedido por su contenido. Con algún
dato distinto, es otro pedido y crea otra organización.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 201 | Se creó la organización con su sede, o es un pedido repetido. | `{ "organizationId", "clinicId" }` |
| 400 | La entrada es inválida. | `{ "message": "<primer error>" }` |
| 403 | No es el dueño de la cuenta. | `{ "message": "No tienes permiso para hacer esto." }` |
| 409 | El mismo pedido llegó dos veces a la vez y el primero todavía no termina. | `{ "message": "Tu consultorio ya se está creando." }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos crear tu consultorio. Intenta de nuevo." }` |

### `GET /api/organizations`: tus consultorios

Las organizaciones de las que el usuario es miembro, con sus sedes. La app la
usa para saber en qué sede guardar el horario, por ejemplo si cerró la app
después de crear el consultorio.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | Siempre; la lista puede estar vacía. | `{ "organizations": [{ "id", "name", "clinics": [{ "id", "name", "address" }] }] }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos cargar tu consultorio. Intenta de nuevo." }` |

### `PUT /api/clinics/{resourceId}/doctors/me/schedule`: tu horario

Guarda el horario semanal del usuario en esa sede (`USER#<id>`,
`SK SCHEDULE#<clinicId>`), y reemplaza el anterior si había. La `policy()`
exige ser miembro de la sede. Además, el usuario tiene que atender ahí: una
membership directa `DOCTOR` sobre la sede. El rol que hereda de la organización
no basta, porque ser administrador no es atender.

`weeklySchedule`, sus reglas y sus mensajes son los de la spec anterior: de 1 a
70 bloques, sin solapes, en hora de pared de la sede. Ya no existe `skip`.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | El horario quedó guardado. | `{ "weeklySchedule" }`, ordenado por día y hora de inicio. |
| 400 | La entrada es inválida. | `{ "message": "<primer error>" }` |
| 403 | No atiende en esa sede. | `{ "message": "No tienes permiso para hacer esto." }` |
| 404 | No es miembro de la sede, o no existe. | `{ "message": "No encontramos lo que buscas." }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos guardar tu horario. Intenta de nuevo." }` |

### `GET /api/clinics/{resourceId}/doctors/me/schedule`: tu horario guardado

El horario del usuario en esa sede, para que la app lo muestre al volver. Exige
lo mismo que guardarlo.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | Siempre que pueda verlo. | `{ "weeklySchedule" }`, o `{ "weeklySchedule": null }` si no lo guardó. |
| 403 y 404 | Como al guardarlo. | Como al guardarlo. |

### `POST /api/users/me/onboarding/complete`: terminar

Guarda `OnboardingCompletedAt` en el usuario. Antes comprueba que estén los
pasos obligatorios: los datos personales, el plan de la cuenta y la
organización. El horario y las invitaciones no hacen falta: son opcionales.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | Terminó, o ya había terminado: no cambia la fecha. | `{ "onboardingStep": "COMPLETED" }` |
| 409 | Falta un paso obligatorio. | `{ "message": "Te falta completar un paso.", "onboardingStep": "<el que falta>" }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos terminar la configuración. Intenta de nuevo." }` |

## La `policy()` (cambia)

- En lugar de un paso del onboarding, cada ruta declara si exige haberlo
  terminado. Por defecto, sí.
- Si lo exige y el usuario no tiene `OnboardingCompletedAt`, responde 403 con
  `{ "message": "Termina de configurar tu cuenta." }`, sin `onboardingStep`:
  calcularlo en cada pedido obligaría a leer otros dominios. La app lo pide a
  `GET /api/me`.
- El resto de la policy no cambia: confirmación del correo, membership sobre el
  recurso, roles y la herencia del rol de la organización en sus sedes.

## El registro (cambia)

`POST /api/auth/sign-up/confirm` deja de guardar `OnboardingStep`. Los usuarios
que ya lo tienen lo conservan, pero nadie lo lee.

## Fuera de alcance

- **Invitar a alguien:** su ruta, sus correos y aceptar la invitación. Llegan
  con su propia spec, que agrega la fila `INVITE` al paso calculado.
- **Platform:** las pantallas, el avance y llevar a cada persona a su paso según
  `GET /api/me`. Van en el plan y el mockup de platform.
- **Editar después del onboarding:** editar el consultorio (WIZ-79) y cambiar de
  plan. «Mi perfil» y «Mi disponibilidad» pueden usar las rutas de esta spec,
  pero sus pantallas van aparte.
- **El onboarding de las personas invitadas.**
- **Borrar `OnboardingStep` de los usuarios que ya lo tienen.**
- **La finalidad del celular en la política de privacidad** (WIZ-80), que va
  antes de publicar el onboarding.

## Riesgos aceptados

- **El backend no obliga al orden de los pasos.** Alguien que llame a la API
  directamente puede crear la sede antes de elegir el plan. No deja datos
  rotos, y terminar el onboarding igual exige los tres pasos obligatorios.
- **`GET /api/me` lee más:** el plan de la cuenta, además de lo que ya leía. Es
  una lectura más, y sólo en esa ruta.
- **Dos pedidos idénticos en 24 horas son uno solo.** Quien quiera crear dos
  organizaciones con el mismo nombre, la misma dirección y la misma especialidad
  el mismo día obtiene una. Con cualquier dato distinto, se crean las dos.
- **Un paso opcional omitido puede volver a aparecer:** quien omite «Invitar» y
  sale antes de guardar u omitir el horario vuelve a verlo. El humano lo
  prefirió a guardar los pasos omitidos (PRD, fila 13).

## Criterios de aceptación

- `GET /api/me` responde `PERSONAL_DATA` mientras al usuario le falte el nombre,
  el apellido o el celular.
- `GET /api/me` responde `PLAN` cuando tiene los datos y su cuenta no tiene
  plan, y `CLINIC` cuando tiene el plan y no es `ADMIN` de una organización de
  su cuenta.
- `GET /api/me` responde `SCHEDULE` cuando tiene los tres pasos obligatorios y
  no terminó, haya guardado o no su horario.
- `GET /api/me` responde `COMPLETED` cuando tiene `OnboardingCompletedAt`,
  aunque después le falte algún dato.
- `PUT /api/users/me` guarda el nombre, el apellido, el celular con `+51` y el
  tratamiento, antes y después de terminar el onboarding.
- Un celular que no es de Perú, o un nombre vacío, responde 400 y no guarda
  nada.
- `PUT /api/accounts/me/subscription` con `FREE` crea el plan de la cuenta,
  indexado por plan, y repetirlo responde 200 sin cambiar nada.
- Durante la beta, un plan que no es `FREE` responde 400 y no guarda nada.
- Sólo el dueño de la cuenta puede guardar el plan y crear la organización;
  otro usuario recibe 403.
- `POST /api/organizations` crea, en una transacción, la organización, la sede,
  la membership `ADMIN` sobre la organización y la membership `DOCTOR` sobre la
  sede con la especialidad.
- El mismo pedido de crear una organización, repetido dentro de 24 horas, crea
  una sola y responde las dos veces el mismo 201, con los mismos ids.
- De dos pedidos idénticos a la vez, sólo uno crea la organización.
- Un pedido con algún dato distinto crea otra organización en la misma cuenta.
- `GET /api/organizations` responde las organizaciones de las que el usuario es
  miembro, con sus sedes, y una lista vacía si no tiene ninguna.
- `PUT /api/clinics/{resourceId}/doctors/me/schedule` guarda el horario de quien
  atiende en la sede, y reemplaza el anterior.
- Guardar el horario en una sede donde el usuario no atiende responde 403,
  aunque sea administrador de su organización; en una sede de la que no es
  miembro, o que no existe, responde 404.
- Un horario con bloques que se solapan o con el inicio después del fin
  responde 400 y no guarda nada.
- `POST /api/users/me/onboarding/complete` guarda `OnboardingCompletedAt` cuando
  están los tres pasos obligatorios, con o sin horario.
- Terminar con un paso obligatorio pendiente responde 409 con ese paso y no
  guarda nada; terminar dos veces responde 200 sin cambiar la fecha.
- Una ruta que exige el onboarding terminado responde 403 a quien no lo terminó.
- El registro ya no guarda `OnboardingStep`.
- Todas las rutas exigen la clave de platform y el ID token, y declaran su
  policy.
- Ni los datos personales ni los tokens aparecen en los logs.
