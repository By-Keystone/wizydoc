# Plan: el «WhatsApp o teléfono para pacientes» con el backend serverless

- Continúa [inicio-sede-uso-mes](../inicio-sede-uso-mes/plan.md), D-4: con
  `serverless`, Inicio esconde «Agregar número» y «Cambiar» porque backend-infra
  no guardaba el número. Ya lo guarda
  (`backend-infra/docs/spec/clinic-patient-contact`, #239).
- Todo va detrás de `BACKEND=serverless`. Sin él, nada cambia.
- **Paridad:** el diálogo, los textos y los mensajes son los de hoy. Sin
  mockup: la pantalla no cambia.

## Hoy

- **[código]** `dashboard/page.tsx` pasa
  `canEditPatientContact={!isServerlessBackend()}` a la tarjeta de uso, en los
  dos lugares donde la pinta.
- **[código]** `update-patient-contact.action.ts` llama al api viejo
  (`PUT /clinic/{id}/patient-contact`) y refresca la tarjeta con
  `revalidateTag`:
  - 400: el mensaje del backend bajo el campo;
  - 403: «Solo un administrador puede cambiar este número.».
- **[código]** Con `serverless`, la tarjeta y el link cerrado ya leen
  `patientContact` de backend-infra.

## Decisiones

**D-1. La action llama a backend-infra con `serverless`:**
`PUT /api/clinics/{id}/patient-contact` con la sesión (`backendFetch`), con el
id de la sede como lo guarda el backend (`segmentId`). Los mismos mensajes que
hoy para 400 y 403. El 401 va al login, como el resto de las actions.

**D-2. Después de guardar, Inicio se vuelve a pintar.** La tarjeta de
`serverless` no usa el caché de Next, así que en lugar del tag se refresca la
página de Inicio (`revalidatePath`).

**D-3. Inicio vuelve a ofrecer «Agregar número» y «Cambiar» con
`serverless`.** Se quita la condición de D-4 en los dos lugares.

**D-4. El falso backend guarda el número por sede.** Lo devuelve en el uso
del mes y, con el link cerrado, en el estado del link, como backend-infra.

## Fuera de alcance

- Otros datos de la sede.
- Copiar a backend-infra los números que ya existen: migración de datos del
  corte.

## Partes

| Parte | Qué entrega | Se verifica con | Tamaño |
| --- | --- | --- | --- |
| 1 | Este plan. | Lectura. | — |
| 2 | D-1 a D-4 y sus e2e. | e2e de `serverless` contra el falso backend. `typecheck` y `check`. | ~60 líneas |

## Criterios de aceptación (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] El administrador agrega un número desde Inicio y la tarjeta muestra
  «Tus pacientes ven el aviso … y el número 987 654 321».
- [e2e] Un número inválido muestra el mensaje del backend bajo el campo y el
  diálogo sigue abierto.
- [e2e] Con el link cerrado por el tope, el paciente ve el número guardado.
- Un médico sin rol de administrador no ve «Agregar número» ni «Cambiar».
- Sin `serverless`, el número sigue guardándose en el api viejo.
