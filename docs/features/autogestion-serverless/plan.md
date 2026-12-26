# Plan: la autogestión de la cita con el backend serverless

- **Contrato:** `backend-infra/docs/spec/appointment-self-management/spec.md`
  (#245), con sus correcciones: `manage-link-corrections` (sin el nombre del
  paciente, límite por IP con WAF), `manage-link-contact-email` (los avisos al
  correo de la reserva) y `manage-link-view-clinic` (la vista trae la sede).
- Todo va detrás de `BACKEND=serverless`. Sin él, la página del link sigue con
  el api de Railway.
- **Paridad:** la página del link (`/appointment/manage/[token]`) se ve y se
  comporta como hoy, salvo el saludo (D-3). Sin mockup: la pantalla no cambia.

## Hoy

- **[código]** `page.tsx` lee la cita con `appointmentsApi.getPortal(token)`;
  si no hay, `notFound()`.
- **[código]** Cuatro server actions en `src/lib/actions/appointment/`:
  cancelar, reprogramar, los horarios y si queda alguno. Todas llaman al api
  de Railway con el token en la ruta (`GET /appointment/manage/<token>…`).
- **[código]** La vista (`appointment-portal-view.tsx`) muestra «Hola,
  {patientName}» y, después de cancelar, «Reservar otro horario» con
  `/clinic/{clinicId}/create-appointment`. Los errores los distingue por el
  código: `APPOINTMENT_CHANGED`, `CANCEL_NOT_ALLOWED`,
  `RESCHEDULE_NOT_ALLOWED` y `SLOT_TAKEN`. Backend-infra responde los mismos
  códigos y mensajes.
- **[código]** El layout ya pone `referrer: "no-referrer"` y `noindex`.
- **[código]** `forwardedHeaders` reenvía `x-real-ip` tal como llega.

## Decisiones

**D-1. Un cliente aparte, `src/lib/api/appointments/serverless.ts`**
(`serverlessAppointmentsApi`), como el del portal de reservas:
- Las cinco rutas de backend-infra son `POST` con el token en el cuerpo:
  `/api/booking/manage`, `/cancel`, `/slots`, `/has-slots` y `/reschedule`.
- Valida cada respuesta con Zod y la devuelve en la forma que ya usa la vista
  (`AppointmentPortal`, `DoctorSlots`, `{hasSlots}`).
- «Ver» devuelve `null` en un 404, como `getPortal`.

**D-2. Cada lugar elige.** `page.tsx` y las cuatro actions llaman a
`serverlessAppointmentsApi` cuando `isServerlessBackend()`, y a
`appointmentsApi` si no. Los errores siguen por `toActionState`: los códigos y
los mensajes de backend-infra son los de Railway, así que la vista no cambia.

**D-3. Saludo sin nombre.** Backend-infra no devuelve el nombre del paciente:
la ficha puede ser de otra persona con el mismo documento
(`manage-link-corrections`). `AppointmentPortal.patientName` pasa a ser
`string | null`, y la vista muestra «Hola» sin nombre cuando es `null`. Con el
api de Railway sigue «Hola, Lucía».

**D-4. La IP del paciente en cada llamada del link.** WAF cuenta los pedidos
por `x-real-ip` y bloquea con 400 «La solicitud no es válida.» los del link
que no la traen. `backendFetch` ya la reenvía.
- En las llamadas del link, una IPv6 va como la dirección de su red /64
  (`2001:db8:1:2::`), que sigue siendo una IP válida: WAF no agrupa por
  prefijo, y sin esto quien tiene un /64 cambia de dirección en cada pedido.
- En las demás llamadas va completa: el registro guarda la IP con la
  aceptación de los términos, y los límites de `users` ya agrupan por /64 en
  el backend.
- En todas, una IPv4 mapeada en IPv6 (`::ffff:1.2.3.4`) va como la IPv4, y un
  valor que no es una IP no se reenvía, como hace el backend.

**D-6. «Sin horarios» no habla de otros médicos.** Backend-infra no ofrece
otro médico (fuera de alcance), así que la página dice «No hay horarios libres
para reprogramar tu cita en las próximas semanas», que vale para los dos
backends. Sin el nombre del médico, la nota de la cita actual lo omite.

**D-5. El falso backend responde las cinco rutas.**
- Un gancho de prueba, `POST /__appointment`, crea una cita con su token y sus
  datos (fecha, hora, estado, reprogramaciones, plan) y la guarda en memoria.
- Las rutas aplican las reglas que la vista necesita ver: 12 horas, una
  reprogramación, horario tomado, link de otra cita o de Gratis.
- Como WAF, responden 400 sin `x-real-ip`. Guardan la última IP recibida, que
  las pruebas leen con `GET /__appointment?token=…`, para comprobar D-4.
- Las pruebas mandan la IP del navegador con `extraHTTPHeaders`, como haría el
  borde de Vercel.

## Fuera de alcance

- Ofrecer otro médico de la misma sede cuando el suyo no tiene horarios:
  backend-infra no lo implementa (spec, «Fuera de alcance»). La vista ya muestra
  «sin horarios» con la opción de cancelar.
- Probar WAF, SES y DynamoDB de verdad: staging. Ahí también se repite que el
  pedido 31 de una IP responde 429 y uno sin `x-real-ip` responde 400.

## Partes

| Parte | Qué entrega | Se verifica con | Tamaño |
| --- | --- | --- | --- |
| 1 | Este plan. | Lectura. | — |
| 2 | D-1 a D-6 y sus e2e. | e2e de `serverless` contra el falso backend. `typecheck` y `check`. | ~250 líneas |

## Criterios de aceptación (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] Con el link se ve la cita (sede, médico, fecha), con «Hola» sin
  nombre.
- [e2e] Cancelar con un motivo muestra «Tu cita está cancelada» y «Reservar
  otro horario» lleva al portal de la sede.
- [e2e] Reprogramar a un horario libre muestra la cita nueva; después ya no se
  ofrece reprogramar.
- [e2e] Un link inventado, o de una cuenta en Gratis, muestra «Este enlace ya
  no está disponible».
- [e2e] A menos de 12 horas, la página dice que ya no se puede cambiar la cita
  desde el link.
- Si otro paciente toma el horario mientras se reprograma, se ve «Otro paciente
  acaba de tomar el horario…» y se puede elegir otro.
- [e2e] Cada llamada del link llega al backend con la IP del navegador; una
  IPv6, como la dirección de su red /64.
- [e2e] Fuera del link, una IPv6 llega completa (el registro la guarda con los
  términos).
- Sin `serverless`, la página sigue con el api de Railway y saluda con el
  nombre.
