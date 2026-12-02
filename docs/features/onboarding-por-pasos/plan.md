# Plan: la UI del onboarding por pasos en platform

- **PRD:** [prd.md](./prd.md) (qué y por qué). Este plan dice cómo se hace en
  `platform`.
- **Contrato:** `backend-infra/docs/spec/onboarding-by-subdomain/spec.md`, ya
  desplegado en staging, y `backend-infra/docs/spec/phone-south-america/spec.md`
  (nueva, en este PR): el celular acepta números de Sudamérica.
- **Sigue a** `docs/features/sesion-cognito/plan.md`: la sesión de Cognito, el
  login y `getMe()` con `onboardingStep` ya están en `main`.
- **Se hace paso por paso.** Este plan detalla el paso 1 («Tus datos») y lo
  común a todos los pasos. Cada paso siguiente suma su sección y su parte del
  mockup en un PR de docs antes de su código.
- Todo va detrás de `BACKEND=serverless`. Sin él, `/onboarding` sigue mostrando
  el formulario de primer-uso, sin cambios.

## Hoy

- **[código]** Con `serverless`, `/onboarding` llega con la sesión de Cognito y
  `getMe()` trae `onboardingStep`, pero la página muestra el formulario de
  primer-uso, que llama a `POST /account` del api viejo y no funciona.
- **[código]** No hay forma de cerrar sesión con `serverless`: «Cerrar sesión»
  sólo está en el menú del panel (D-6 de sesion-cognito).
- **[código]** «Mi perfil» (`personal-data-card.tsx`) ya tiene el tratamiento
  («Sin tratamiento», «Dr.», «Dra.») y la frase «Así te ven tus pacientes al
  reservar».

## Contrato del paso 1

`PUT /api/users/me`, con la sesión. Cuerpo:
`{ givenName, familyName, phone, treatment }`.

| Código | Qué hace platform |
| --- | --- |
| 200 | Vuelve a `/onboarding`, que muestra el paso que calcula `GET /api/me` (`PLAN`). |
| 400 | Muestra el `message` del backend sobre el botón. No debería pasar: platform valida antes con las mismas reglas. |
| 401 | Lleva a `/login`. |
| Otro (500, sin red) | «No pudimos guardar tus datos. Intenta de nuevo.» |

Reglas del backend (`backend-infra/src/subdomains/users/domain/value-objects/`):
- `givenName` y `familyName`: se recortan, obligatorios, hasta 100 caracteres.
  «Escribe tu nombre.», «Escribe tu apellido.», «El nombre no puede tener más
  de 100 caracteres.» y «El apellido no puede tener más de 100 caracteres.».
- `phone`: con la spec `phone-south-america`, un número válido de Perú,
  Colombia, Chile, Argentina, Ecuador, Bolivia, Paraguay, Uruguay, Venezuela o
  Brasil, validado con `libphonenumber-js`; sin `+` es de Perú. Se guarda en
  formato internacional. «Escribe tu celular.», «Por ahora sólo aceptamos
  números de Sudamérica.» o «Revisa el número: no es válido para ese país.».
  Llega a `main` con la parte 1, antes que el paso 1.
- `treatment`: `DR`, `DRA` o `null`.

## Decisiones

**D-1. `/onboarding` elige la pantalla con `onboardingStep`.**
- Con `serverless`, `page.tsx` lee `getMe()` y muestra la pantalla del paso:
  `PERSONAL_DATA` → «Tus datos». Los pasos que todavía no tienen pantalla
  siguen mostrando el formulario de primer-uso hasta su parte; con
  `serverless` ya no funciona hoy, así que no empeora nada.
- Cada paso guarda y vuelve a `/onboarding` con `redirect`. El paso siguiente
  lo decide siempre el backend: platform no lleva el orden.
- El layout ya redirige al panel con `COMPLETED` (D-4 de sesion-cognito).

**D-2. El avance dice «Paso N de 4» con el número fijo de cada paso.**
- `OnboardingProgress` muestra «Paso 1 de 4» y una barra de cuatro tramos; en
  el paso 4 agrega «Opcional».
- **Se aparta de la propuesta del PRD** (4.1: «el avance cuenta sólo los pasos
  que esa persona va a ver»). Para eso habría que recordar en qué paso entró
  cada persona, y el backend no lo guarda: quien vuelve después de «Tus datos»
  vería «Paso 1 de 3» y, en el mismo flujo sin cerrar la app, «Paso 2 de 4».
  El número fijo es siempre el mismo para el mismo paso. **A aprobar.**

**D-3. «Tus datos» tiene los campos del PRD (4.2), en este orden.**

| Campo | Control | Autocompletado | Notas |
| --- | --- | --- | --- |
| Tratamiento | `Select`: «Sin tratamiento», «Dr.», «Dra.» | — | Opcional. Ayuda: «Opcional. Sin tratamiento, tus pacientes ven solo tu nombre.», la de «Mi perfil». |
| Nombre | `Input` | `given-name` | |
| Apellido | `Input` | `family-name` | |
| Celular | `PhoneInput`, con selector de país y Perú elegido | `tel-national`, `inputMode="tel"` | Ayuda: «Para ayudarte con tu cuenta. Tus pacientes no lo ven.» |

- **El selector muestra sólo los diez países de Sudamérica** que acepta el
  backend, en este orden: Perú primero y después los demás por nombre
  (Argentina, Bolivia, Brasil, Chile, Colombia, Ecuador, Paraguay, Uruguay y
  Venezuela). `PhoneInput` gana una prop `countries` para eso; «Mi perfil»
  sigue con su lista de hoy.
- Platform manda el número con el código del país elegido (`+57…`), como ya
  hace `PhoneInput`.
- Debajo de los campos, la vista previa en vivo: «Así te verán tus pacientes:
  **Dra. Ana Pérez**». Aparece cuando hay nombre; sin tratamiento muestra sólo
  el nombre completo.
- Título «Tus datos»; descripción «Tus pacientes verán tu nombre al
  reservar.»; botón «Continuar» a lo ancho.
- El correo no se muestra como campo: va en el pie (D-6).

**D-4. Platform valida antes de llamar, con las reglas y los mensajes del
backend.**
- Como en el registro (D-7 de registro-con-codigo): un esquema de Zod en
  `lib/onboarding/personal-data.ts` con las reglas de arriba. El celular se
  valida con `libphonenumber-js` (`min`) y la misma lista de países que el
  backend. Los errores van bajo cada campo y el foco al primero con error.
- La validación corre en la server action, así que la librería no llega al
  navegador.
- Las reglas llevan el comentario de dónde salen, como `cognito-session.ts`.
  Si cambian, se cambian juntas.
- El navegador no valida (`noValidate`): los mensajes son los nuestros.

**D-5. Guardar es una server action.**
- `lib/actions/onboarding/save-personal-data.action.ts` valida, llama a
  `PUT /api/users/me` con `backendFetch` y la sesión, y hace
  `redirect("/onboarding")`.
- El cliente de api va en `lib/api/users/index.ts` (`usersApi.updateMe`).
- El formulario conserva lo escrito si hay error (como «Mi perfil», con
  `onSubmit` y `useFormAction`) y deshabilita el botón mientras guarda
  («Guardando…»), para no mandar dos veces.
- El `redirect()` de la action se deja pasar con `unstable_rethrow`, como en el
  login.

**D-6. Cada paso tiene «Cerrar sesión» en el pie de la tarjeta.**
- Pie, en dos líneas: «Entraste como ana@consultorio.pe» y debajo «Cerrar
  sesión». Así se ve con qué cuenta está, ya que el correo no es un campo; en
  una sola línea, un correo largo parte el enlace.
- `lib/actions/session/sign-out.action.ts` llama a `POST /api/auth/sign-out`
  con el refresh token, borra las tres cookies y redirige a `/login`. Si
  Cognito falla, borra las cookies igual: la persona quiso salir.
- Es un `<form>` con su action, sin JavaScript propio: funciona aunque el
  botón se pulse antes de hidratar.
- Sólo con `serverless`; el formulario de primer-uso no cambia.

**D-7. El tratamiento y la vista previa se comparten con «Mi perfil».**
- `lib/treatment.ts` (nuevo): las opciones del `Select` y
  `displayName(treatment, name, lastName)`. `personal-data-card.tsx` pasa a
  importar las opciones de ahí; su vista previa sigue leyendo
  `doctorDisplayName` del api, sin cambios.

## Paso 2: «Tu plan»

### Contrato

`PUT /api/accounts/me/subscription`, con la sesión. Cuerpo: `{ "plan": "FREE" }`.

| Código | Qué hace platform |
| --- | --- |
| 200 | Vuelve a `/onboarding`, que muestra el paso siguiente (`CLINIC`). También si la cuenta ya tenía Gratis: el backend responde 200 sin cambiar nada. |
| 400 | Muestra el `message` del backend sobre el botón («Durante la beta, todas las cuentas empiezan en Gratis.»). No debería pasar: la pantalla sólo deja elegir Gratis. |
| 401 | Lleva a `/login`. |
| 403 | «No tienes permiso para hacer esto.», el mensaje del backend. Sólo el dueño de la cuenta ve el onboarding (sección 6 del PRD), así que tampoco debería pasar. |
| Otro (500, sin red) | «No pudimos guardar tu plan. Intenta de nuevo.» |

### Decisiones

**D-8. «Tu plan» muestra los cuatro planes como opciones, uno debajo del otro.**
- Título «Tu plan»; descripción «Ningún plan limita médicos. Cambian las citas
  al mes y las sedes.» (PRD 4.3).
- Cada plan es una opción de un grupo de radio, con su nombre, su precio y sus
  límites, en una línea por dato:

| Plan | Precio | Límites |
| --- | --- | --- |
| Gratis | S/ 0 | 10 citas al mes · 1 sede |
| Consultorio | S/ 79 al mes | 150 citas al mes · 1 sede |
| Clínica | S/ 199 al mes | 600 citas al mes · 3 sedes |
| Red | A medida | Citas y sedes a medida |

- Los datos salen de `PRODUCT.md` («Planes») y van en `lib/plans.ts`, que hoy
  sólo tiene una etiqueta por plan y no dice las citas de los de pago.
- Gratis viene elegido. Consultorio, Clínica y Red se ven deshabilitados
  (`disabled`, con menos contraste), no ocultos: así el médico sabe qué hay
  después.
- Debajo de los planes, el aviso de la beta, el mismo texto que hoy tiene «Tu
  consultorio»: «Durante la beta, todas las cuentas empiezan en Gratis y los
  planes de pago se activan a pedido.»
- Nada coral (decisión de primer-uso): la opción elegida va en el verde de la
  marca.

**D-9. «Continuar» guarda Gratis con una server action.**
- `lib/actions/onboarding/choose-plan.action.ts` llama a
  `PUT /api/accounts/me/subscription` con el plan del formulario y hace
  `redirect("/onboarding")`, como D-5. Valida que el plan sea uno de
  `PLAN_VALUES`; el backend decide si lo acepta en la beta.
- El cliente de api va en `lib/api/accounts/index.ts`
  (`accountsApi.chooseSubscription`).

**D-10. «Atrás» vuelve a «Tus datos» con lo que ya guardó.**
- «Atrás» es un enlace a `/onboarding?paso=datos`. Con `paso=datos`, la página
  muestra «Tus datos» aunque el backend diga `PLAN` o `CLINIC`, con los campos
  llenos con lo guardado. Al guardar, vuelve a `/onboarding` y el backend la
  lleva otra vez a «Tu plan».
- `paso=datos` sólo vale antes de crear el consultorio (`PLAN` o `CLINIC`).
  Con cualquier otro paso se ignora: una vez creado el consultorio, los datos
  se cambian en «Mi perfil» (PRD 4.1).
- Para llenar los campos, `Me` gana `phone` y `treatment` (con el api, `null`).
  `PersonalDataStep` recibe los valores iniciales por props, y `PhoneInput`
  separa el código del país con `splitPhone`, que ya existe.
- **Se aparta un poco del PRD** («vuelve al paso anterior sin perder lo
  escrito»): en «Tu plan» no hay nada escrito que perder, y lo de «Tus datos»
  ya está guardado. Lo que se ve al volver es lo guardado, no lo que se
  hubiera escrito sin guardar.
- Botones: «Continuar» a lo ancho y, debajo, «Atrás» como botón secundario a
  lo ancho. En el celular, los dos al alcance del pulgar.

**D-11. La parte suma el paso 2 a la elección de pantalla (D-1):** `PLAN` →
«Tu plan», con «Paso 2 de 4».

### Archivos de la parte 3

- `platform/src/lib/plans.ts`: nombre, precio y límites de cada plan.
- `platform/src/app/(auth)/onboarding/page.tsx`: D-10 y D-11.
- `platform/src/app/(auth)/onboarding/steps/plan-step.tsx` (nuevo).
- `platform/src/app/(auth)/onboarding/steps/personal-data-step.tsx`: valores
  iniciales.
- `platform/src/lib/actions/onboarding/choose-plan.action.ts` (nuevo).
- `platform/src/lib/api/accounts/index.ts` (nuevo).
- `platform/src/lib/auth/me.ts` y `platform/src/lib/api/me/index.ts`: `phone`
  y `treatment`.
- Pruebas: `e2e/support/fake-backend.mjs` (suma
  `PUT /api/accounts/me/subscription` y el paso `CLINIC`) y
  `e2e/serverless/onboarding-plan.spec.ts` (nuevo).

### Criterios de aceptación del paso 2 (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] Después de «Tus datos» se ve «Tu plan» con «Paso 2 de 4» y los cuatro
  planes, con Gratis elegido y los otros tres deshabilitados.
- [e2e] «Continuar» guarda Gratis (el backend recibe `{ "plan": "FREE" }`) y
  lleva al paso siguiente.
- [e2e] Si el backend falla, muestra «No pudimos guardar tu plan. Intenta de
  nuevo.» y sigue en «Tu plan».
- [e2e] «Atrás» muestra «Tus datos» con «Paso 1 de 4» y los datos guardados;
  al continuar, vuelve a «Tu plan».
- [e2e] Con el consultorio ya creado, `/onboarding?paso=datos` no muestra «Tus
  datos».
- A 375 px los planes van uno debajo del otro, sin desplazamiento horizontal.

## Paso 3: «Tu consultorio»

### Contrato

`POST /api/organizations`, con la sesión. Cuerpo: `{ name, address, specialty }`.

| Código | Qué hace platform |
| --- | --- |
| 201 | Vuelve a `/onboarding`, que muestra el paso siguiente (`SCHEDULE`). Un pedido idéntico dentro de 24 horas también responde 201, con los mismos ids, y no crea otra organización. |
| 400 | Muestra el `message` del backend sobre el botón. No debería pasar: platform valida antes con las mismas reglas. |
| 401 | Lleva a `/login`. |
| 403 | «No tienes permiso para hacer esto.», el mensaje del backend. |
| 409 | «Tu consultorio ya se está creando.», el mensaje del backend: el mismo pedido llegó dos veces a la vez. |
| Otro (500, sin red) | «No pudimos crear tu consultorio. Intenta de nuevo.» |

Reglas del backend (`create-organization.usecase.ts`), todas recortadas:
- `name`: obligatorio, hasta 100. «Escribe el nombre de tu consultorio.» y «El
  nombre del consultorio no puede tener más de 100 caracteres.».
- `address`: obligatoria, hasta 200. «Escribe la dirección de tu consultorio.»
  y «La dirección no puede tener más de 200 caracteres.».
- `specialty`: obligatoria, hasta 100. «Escribe tu especialidad.» y «La
  especialidad no puede tener más de 100 caracteres.».

### Decisiones

**D-12. «Tu consultorio» es el formulario de primer-uso, con los cambios del
PRD (4.4).**
- Título «Tu consultorio»; descripción «Tus pacientes verán estos datos al
  reservar.» (ya no dice «Es el último paso»). «Paso 3 de 4».
- Los tres campos de hoy, con sus etiquetas, placeholders y autocompletado:
  «Nombre del consultorio» (`organization`), «Dirección» (`street-address`) y
  «Tu especialidad». Sin el aviso de la beta ni el campo oculto del plan: los
  dos pasaron a «Tu plan».
- Botones: «Crear mi consultorio» a lo ancho y, debajo, «Atrás», como en «Tu
  plan». Mientras crea: «Creando tu consultorio…», con el botón deshabilitado.

**D-13. El nombre del consultorio viene sugerido con el nombre guardado.**
- Con «Dra.», «Consultorio de la Dra. Ana Pérez»; con «Dr.», «Consultorio del
  Dr. Juan Pérez»; sin tratamiento, «Consultorio de Ana Pérez». Usa el nombre y
  el apellido como los guardó.
- Si la sugerencia pasa de 100 caracteres, el campo queda vacío, con el
  placeholder de hoy.
- La sugerencia se arma en el servidor con lo que devuelve `GET /api/me`, así
  que si vuelve a «Tus datos» y cambia su nombre, se actualiza sola.

**D-14. Lo escrito no se pierde al ir y volver con «Atrás».**
- El borrador de los tres campos se guarda en `sessionStorage`
  (`onboarding-clinic-draft`) mientras escribe, y se recupera al volver al
  paso. Se borra al crear el consultorio.
- Si el borrador tiene un nombre que el médico editó, se usa ese y no la
  sugerencia: «salvo que ya la haya editado» (PRD 4.4). Si el nombre del
  borrador es la sugerencia de antes, se reemplaza por la nueva.
- `sessionStorage` es de esa pestaña y se borra al cerrarla. La dirección de un
  consultorio no es un dato de salud ni del paciente.
- Si `sessionStorage` no está disponible (navegación privada en algunos
  navegadores), el paso funciona igual, sin borrador.

**D-15. «Atrás» vuelve a «Tu plan».**
- Es un enlace a `/onboarding?paso=plan`, como D-10: con el paso en `CLINIC`,
  la página muestra «Tu plan» con Gratis elegido. «Continuar» guarda Gratis
  otra vez (el backend responde 200 sin cambiar nada) y vuelve aquí.
- `paso=plan` sólo vale con el paso en `CLINIC`.

**D-16. Crear es una server action, como D-5 y D-9.**
- `lib/actions/onboarding/create-clinic.action.ts` valida con las reglas de
  arriba (`lib/onboarding/clinic.ts`) y llama a `POST /api/organizations`.
- **A diferencia de los otros pasos, responde `success` en vez de redirigir,**
  y el formulario borra su borrador y va a `/onboarding`. Un `redirect` no se
  distingue en el cliente del de `/login` por sesión vencida, y en ese caso el
  borrador tiene que quedar.
- El cliente de api va en `lib/api/organizations/serverless.ts`
  (`serverlessOrganizationsApi.create`): `index.ts` ya es el del api viejo.
- **Hasta la parte 5, el paso `SCHEDULE` sigue mostrando el formulario de
  primer-uso**, que con `serverless` no funciona. Producción sale con todas las
  partes juntas, así que no llega a nadie así.

### Archivos de la parte 4

- `platform/src/app/(auth)/onboarding/page.tsx`: D-15 y el paso `CLINIC`.
- `platform/src/app/(auth)/onboarding/steps/clinic-step.tsx` (nuevo).
- `platform/src/lib/onboarding/clinic.ts` (nuevo): el esquema y la sugerencia
  del nombre.
- `platform/src/lib/actions/onboarding/create-clinic.action.ts` (nuevo).
- `platform/src/lib/api/organizations/serverless.ts` (nuevo).
- Pruebas: `e2e/support/fake-backend.mjs` (suma `POST /api/organizations`) y
  `e2e/serverless/onboarding-clinic.spec.ts` (nuevo).

### Criterios de aceptación del paso 3 (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] Después de «Tu plan» se ve «Tu consultorio» con «Paso 3 de 4» y el
  nombre sugerido: «Consultorio de la Dra. Ana Pérez» con «Dra.»,
  «Consultorio de Ana Pérez» sin tratamiento.
- [e2e] Con los tres campos, «Crear mi consultorio» crea la organización (el
  backend recibe `{ name, address, specialty }`) y lleva al paso siguiente.
- [e2e] Sin dirección o sin especialidad, muestra el mensaje bajo el campo, no
  llama al backend y conserva lo escrito.
- [e2e] Si el backend falla, muestra «No pudimos crear tu consultorio. Intenta
  de nuevo.» y conserva lo escrito.
- [e2e] «Atrás» lleva a «Tu plan»; al continuar vuelve a «Tu consultorio» con
  lo que había escrito.
- [e2e] Si vuelve a «Tus datos» y cambia su nombre sin haber editado la
  sugerencia, la sugerencia usa el nombre nuevo.
- Un doble clic en «Crear mi consultorio» crea una sola organización.

## Fuera de alcance

- El paso 4 y terminar el onboarding: en su parte.
- Invitar: no hay invitaciones en `backend-infra` (sección 5 del PRD).
- Lo que ve la persona al terminar: el panel todavía no funciona con
  `serverless`. Se decide antes de la parte del paso 4.
- «Mi perfil» contra el backend nuevo.

## Partes

| Parte | Qué entrega | Se verifica con | Tamaño |
| --- | --- | --- | --- |
| 1 | Este plan, el mockup del paso 1 y, por decisión del humano el 2 de diciembre, en el mismo PR, **el celular de Sudamérica en `backend-infra`**: la spec `phone-south-america`, `phone.vo.ts` con `libphonenumber-js` (dependencia nueva, aprobada ese día) y sus pruebas, una por criterio. | Lectura y Lavish; `typecheck`, `check` y `test` de `backend-infra`. | ~60 líneas |
| 2 | **Paso 1:** D-1 a D-7, con `libphonenumber-js` en platform. | e2e de `serverless` contra el falso backend, que suma `PUT /api/users/me`. `typecheck` y `check`. | ~300 líneas |
| 3 | **Paso 2, «Tu plan»:** D-8 a D-11 (ver «Paso 2: «Tu plan»» más arriba). | e2e de `serverless` contra el falso backend. `typecheck` y `check`. | ~220 líneas |
| 4 | **Paso 3, «Tu consultorio»:** D-12 a D-16 (ver «Paso 3: «Tu consultorio»» más arriba). | e2e de `serverless` contra el falso backend. `typecheck` y `check`. | ~260 líneas |
| 5 | Paso 4, «Tu horario», y terminar el onboarding. | — | — |

### Archivos de la parte 1 en `backend-infra`

- `backend-infra/package.json` y su lockfile: `libphonenumber-js`.
- `backend-infra/src/subdomains/users/domain/value-objects/phone.vo.ts`.
- Pruebas: `backend-infra/test/subdomains/users/phone.vo.test.ts` y
  `update-profile.test.ts`.

### Archivos de la parte 2

- `platform/package.json` y su lockfile: `libphonenumber-js`.
- `platform/src/components/ui/phone-input.tsx`: la prop `countries`.
- `platform/src/app/(auth)/onboarding/page.tsx`: D-1.
- `platform/src/app/(auth)/onboarding/steps/onboarding-step-card.tsx`
  (nuevo): la tarjeta común, con el avance y el pie.
- `platform/src/app/(auth)/onboarding/steps/onboarding-progress.tsx` (nuevo).
- `platform/src/app/(auth)/onboarding/steps/personal-data-step.tsx` (nuevo).
- `platform/src/lib/onboarding/personal-data.ts` (nuevo): el esquema.
- `platform/src/lib/actions/onboarding/save-personal-data.action.ts` (nuevo).
- `platform/src/lib/actions/session/sign-out.action.ts` (nuevo).
- `platform/src/lib/api/users/index.ts` (nuevo) y
  `platform/src/lib/api/session/index.ts` (`signOut`).
- `platform/src/lib/treatment.ts` (nuevo) y
  `platform/src/components/profile/personal-data-card.tsx`.
- Pruebas: `e2e/support/fake-backend.mjs` y
  `e2e/serverless/onboarding-personal-data.spec.ts` (nuevo).

## Criterios de aceptación del paso 1 (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] Quien termina el registro ve «Tus datos» con «Paso 1 de 4».
- [e2e] Con nombre, apellido y un celular válido, «Continuar» guarda y lleva al
  paso siguiente; el backend recibe el celular y, sin tratamiento elegido,
  `treatment: null`.
- [e2e] Sin nombre, sin apellido o con un celular inválido para su país,
  muestra el mensaje bajo el campo, no llama al backend y conserva lo escrito.
- [e2e] Con otro país de Sudamérica elegido (Colombia), el backend recibe el
  número con su código (`+57…`).
- El selector de país muestra sólo los diez países, con Perú elegido.
- [e2e] La vista previa muestra «Dra. Ana Pérez» con «Dra.», y «Ana Pérez» sin
  tratamiento.
- [e2e] Si el backend falla, muestra «No pudimos guardar tus datos. Intenta de
  nuevo.» y conserva lo escrito.
- [e2e] «Cerrar sesión» borra las tres cookies y lleva a `/login`.
- A 375 px no hay desplazamiento horizontal y el botón va a lo ancho.
- El celular abre el teclado de teléfono y los campos usan el autocompletado
  del navegador.
- Sin `serverless`, `/onboarding` sigue mostrando el formulario de primer-uso.
