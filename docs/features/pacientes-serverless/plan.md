# Plan: los pacientes con el backend serverless

- **Contrato:** `backend-infra/docs/spec/patient-records/spec.md` (#256) y su
  plan, con las cuatro rutas en la sede y en la organización (#258, #259,
  #260, #261, #262).
- Todo va detrás de `BACKEND=serverless`. Sin él, las cuatro páginas siguen
  con el api de Railway.
- **Paridad:** la lista, la búsqueda, la ficha y su edición se ven y se
  comportan como hoy. Sin mockup: las pantallas no cambian.

## Hoy

- **[código]** Cuatro páginas: la lista y la ficha, en
  `clinic/[clinicId]/patients` y en `organization/[resourceId]/patients`.
  Usan `PatientsView` y `PatientDetailView`, que sólo reciben el `resourceId`.
- **[código]** `patientsApi` (`src/lib/api/patients/index.ts`) llama a Railway
  en `/patients/in/<resourceId>`. Railway deduce del id si es una sede o una
  organización; backend-infra no: sus rutas son `api/clinics/{id}/patients…`
  y `api/organizations/{id}/patients…`.
- **[código]** `listPatientsAction` valida `resourceId` y `from` con
  `z.uuid()`. Los ids de backend-infra son ULID.
- **[código]** `updatePatientRecordAction` hace el `PATCH` con `doFetchJson`
  directamente, y luego `revalidateTag` de la ficha. El formulario manda los
  datos de salud sólo si los pintó.
- **[código]** `PatientsView` lee la membership con
  `userMembershipsApi.getMembershipForResource`, que sólo existe en Railway.
- **[código]** Las respuestas de backend-infra tienen la forma de las de
  Railway (spec): `{data, hasMore, nextFrom}` y `{data: {patient, history,
  metrics}}`; el 402, el 403 y los 400 traen el mensaje en español.

## Decisiones

**D-1. Un cliente aparte, `src/lib/api/patients/serverless.ts`**
(`serverlessPatientsApi`), con las mismas funciones que `patientsApi` más
`updatePatient`:
- Cada función recibe el `scope` (`"CLINIC"` u `"ORGANIZATION"`) y arma la
  ruta con `pathSegment`, con la sesión (`backendFetch` con `session: true`).
- Valida cada respuesta con Zod y la devuelve en los tipos que ya usan las
  vistas (`PatientsPage`, `PatientDetail`).
- `BackendRequestInit` acepta `PATCH`.

**D-2. El alcance lo dice la página.** Las cuatro páginas ya saben si son de
una sede o de una organización: pasan `scope` a `PatientsView` y a
`PatientDetailView`, y de ahí a `PatientsBrowser`, `RecordForm` y las dos
actions. Con Railway el `scope` no se usa.

**D-3. Cada lugar elige.** Una función `patientsClient()` devuelve
`serverlessPatientsApi` con `isServerlessBackend()` y un adaptador de
`patientsApi` si no, con la misma firma. Las vistas y las actions sólo usan
`patientsClient()`. El `PATCH` de Railway pasa a `patientsApi.updatePatient`,
sin cambiar lo que hace.

**D-4. Los ids en las actions.** `listPatientsAction` acepta para
`resourceId` y `from` un id de hasta 64 caracteres, sin exigir UUID: el
backend valida el suyo y `pathSegment` impide salirse de la ruta. Las dos
actions validan `scope` con un enum.

**D-5. La membership de la lista.** Con `serverless`, `PatientsView` la lee
con `serverlessMembershipsApi.forResource`, la misma lectura que el guard del
layout (con `cache`, sale un solo pedido), como el Inicio de la organización.

**D-6. La caché.** Con `serverless`, la ficha se lee sin caché (`backendFetch`
es `no-store`), así que no hay etiqueta que revalidar; el formulario ya hace
`router.refresh()` después de guardar. Con Railway sigue el `revalidateTag`.

**D-7. El falso backend** suma las cuatro rutas, en la sede y en la
organización, con pacientes sembrados al pedir la primera página. Como en el
resto del falso backend, el correo elige el caso: `gratis` responde 402 en
todas, y `asistente` entra con rol `USER`, que recibe 403 al mandar datos de
salud.

## Fuera de alcance

- Los datos básicos del paciente en Gratis: hoy toda la ficha es de pago,
  como en Railway (spec, «Fuera de alcance»).
- Probar DynamoDB de verdad: staging.

## Partes

| Parte | Qué entrega | Se verifica con | Tamaño |
| --- | --- | --- | --- |
| 1 | Este plan. | Lectura. | — |
| 2 | D-1 a D-7 y sus e2e. | e2e de `serverless` contra el falso backend. `typecheck` y `check`. | ~300 líneas |

## Criterios de aceptación (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] En la sede, «Pacientes» lista a los pacientes con su última visita y
  su próxima cita, y «Cargar más» trae la página siguiente.
- [e2e] En la organización, la lista muestra a los pacientes de todas sus
  sedes.
- [e2e] Buscar por nombre sin tildes o por los dígitos del documento muestra
  sólo a quienes coinciden.
- [e2e] Abrir un paciente muestra su ficha, su historial con la sede y el
  médico, y sus métricas.
- [e2e] Un administrador edita la ficha, datos de salud incluidos, y al
  guardar ve los cambios.
- [e2e] Quien no es administrador ni médico no ve los datos de salud como
  editables y puede corregir el teléfono.
- [e2e] En Gratis, la lista y la ficha muestran la mejora de plan.
- Un campo inválido al guardar muestra el mensaje del backend.
- Sin `serverless`, las cuatro páginas siguen con el api de Railway.
