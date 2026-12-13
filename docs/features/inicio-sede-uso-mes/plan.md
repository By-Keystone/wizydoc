# Plan: Inicio de la sede con el backend nuevo, primera parte (el uso del mes)

- **Sigue a** `docs/features/panel-guard/plan.md`: con `BACKEND=serverless`
  el panel de la sede ya carga su menú lateral, pero Inicio muestra su error
  porque consulta el api viejo.
- **Contratos:**
  - el uso del mes: `GET /api/clinics/{resourceId}/booking-usage`
    (`backend-infra/docs/spec/clinic-booking-usage/spec.md`, #221);
  - los médicos que aparecen en el link y su estado, que ya usa el portal:
    `GET /api/booking/clinics/{clinicId}` y `…/status`
    (`booking-portal-read` y `booking-closed-link`).
- **Decidido por el humano el 10 de diciembre de 2026:** Inicio de la sede va
  en cuatro bloques. Éste es el primero; después vienen los primeros pasos,
  las citas de hoy y las métricas.
- Todo va detrás de `BACKEND=serverless`. Sin él, nada cambia.
- Sin mockup: la pantalla no cambia, salvo lo que todavía no carga (D-4).

## Hoy

- **[código]** `clinic/[clinicId]/dashboard/page.tsx` pide todo al api viejo:
  - la membership (`getMembershipForResource`), para saber si es `ADMIN` y si
    atiende;
  - los médicos del link (`GET /clinic/{id}/doctors`) y el estado del link
    (`…/booking-status`), para `BookingLinkStatus`;
  - el uso del mes (`…/booking-usage`), sólo para `ADMIN`, para
    `BookingUsageCard`;
  - el perfil y el horario, para la guía de primeros pasos (`FirstSteps`);
  - las métricas (`ClinicStats`) y las citas de hoy (`TodayAppointments`).
- **[código]** Con `serverless`, la membership falla sin `catch` y la página
  muestra su `error.tsx`. `TodayAppointments` también falla sin `catch`.
- **[código]** Si la guía de primeros pasos no carga, la página ya tiene un
  camino de respaldo: «Copiar link de reservas» y la tarjeta de uso
  (`CopyLinkOnly`).

## Decisiones

**D-1. La membership sale de la misma lectura que el guard.**
- Con `serverless`, `serverlessMembershipsApi.forResource`, como Inicio de la
  organización. «Atiende» sale de `attends` y no de `doctorProfileId`.

**D-2. La tarjeta de uso sale de la ruta nueva.**
- `serverlessClinicsApi.bookingUsage(clinicId)`, sólo para `ADMIN`, con la
  misma forma que hoy.
- `patientContact` llega `null`: la tarjeta dice que los pacientes no ven
  ningún número hasta migrar la configuración de la sede.

**D-3. Los médicos del link y su estado salen de las rutas del portal.**
- `serverlessBookingApi.clinic` y `.status`, que ya existen (#220).
- **Quien atiende aparece en el link** si su usuario (`getMe`) está entre los
  médicos de la sede: con `serverless`, el médico se identifica por su
  usuario.

**D-4. Lo que todavía no tiene backend no se muestra con `serverless`.**
- **La guía de primeros pasos:** necesita las especialidades del médico en la
  sede, que backend-infra todavía no lee. Va en el bloque 2. Mientras, quien
  atiende y no aparece en el link ve el respaldo de hoy (`CopyLinkOnly`).
- **Las métricas y las citas de hoy:** van en los bloques 3 y 4. Con
  `serverless` no se pintan, en lugar de mostrar un aviso de plan o un error
  que no corresponden.

## Fuera de alcance

- La guía de primeros pasos, las citas de hoy y las métricas con `serverless`.
- Editar el contacto de la sede para pacientes.

## Partes

| Parte | Qué entrega | Se verifica con | Tamaño |
| --- | --- | --- | --- |
| 1 | Este plan. | Lectura. | — |
| 2 | D-1 a D-4. | e2e de `serverless` contra el falso backend. `typecheck` y `check`. | ~120 líneas |

### Archivos de la parte 2

- `platform/src/lib/api/clinics/serverless.ts` (nuevo): el uso del mes.
- `platform/src/app/account/[accountId]/clinic/[clinicId]/dashboard/page.tsx`.
- Pruebas: la ruta del uso del mes en `e2e/support/fake-backend.mjs` y
  `e2e/serverless/clinic-home.spec.ts` (nuevo).

## Criterios de aceptación (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] El administrador de la sede ve Inicio sin error, con la tarjeta de uso
  del mes: las reservas del mes, el tope y el plan siguiente.
- [e2e] Con reservas perdidas, la tarjeta dice «Este mes, N pacientes
  intentaron reservar y no pudieron».
- [e2e] Un médico sin rol `ADMIN` ve Inicio sin la tarjeta de uso.
- [e2e] Con el link funcionando, se ve el estado del link con «Copiar link de
  reservas».
- Con el link cerrado por el tope, el estado del link lo dice.
- Las métricas y las citas de hoy no se muestran.
- Sin `serverless`, Inicio de la sede sigue como hoy.
