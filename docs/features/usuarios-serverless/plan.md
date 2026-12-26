# Plan: las páginas de Usuarios con el backend serverless

- **Contrato:** `backend-infra/docs/spec/user-invitations/spec.md` (#265),
  con las listas ya mergeadas (#266, #267).
- Todo va detrás de `BACKEND=serverless`. Sin él, las dos páginas siguen con
  el api de Railway.
- **Pedido por el humano el 26 de diciembre de 2026:** arreglar las listas
  antes de migrar la invitación. Por eso el plan y el código van en el mismo
  PR.

## Hoy

- **[código]** «Usuarios» de la sede (`ClinicUsersView`) y de la organización
  (`organization/[resourceId]/users/page.tsx`) llaman al api de Railway:
  - `/clinic/:id/users` y `/organization/:id/users`;
  - `/organization/:id/clinics`;
  - el catálogo de especialidades de la organización;
  - `getMembershipForResource`.

  Con `serverless` fallan.

## Decisiones

**D-1. Clientes.** `serverlessClinicsApi.users` y
`serverlessOrganizationsApi.users`, con la sesión y con Zod.

**D-2. La forma de Railway.** La tabla no cambia:
- `doctorProfileId` es el `userId` del médico, porque en backend-infra el
  médico es su usuario;
- cada especialidad es `{ id: nombre, name: nombre }`.

**D-3. La membership** sale de `serverlessMembershipsApi.forResource`, la
misma lectura que el guard del layout. Los ids del camino se decodifican con
`segmentId` antes de llamar al cliente.

**D-4.** Las sedes de la organización y las especialidades no se leen con
`serverless`: sólo las usa el formulario de invitar (D-6).

**D-5.** Sin `serverless`, las dos páginas hacen lo mismo que hoy.

**D-6. Sin invitar ni editar especialidades** con `serverless`, hasta que
backend-infra lo haga (partes 3 a 5 de su plan):
- no se muestra «Invitar usuario»;
- no se muestra la columna «Especialidades», que en Railway sólo aparece
  cuando se pueden editar.

**D-7. El falso backend** responde las dos listas: el dueño del onboarding y
una recepcionista con la invitación pendiente. `medico` recibe 403.

## Partes

| Parte | Qué entrega |
| --- | --- |
| 1 | Este plan y su código, en el mismo PR (pedido del humano). |

Invitar y editar especialidades se suman cuando backend-infra los tenga, en su
propio plan.

## Criterios de aceptación

Con `BACKEND=serverless`:
- [e2e] El administrador ve los usuarios de su sede, con su rol.
- [e2e] El administrador ve a las personas de la organización, con sus
  accesos y la invitación pendiente.
- [e2e] Ninguna de las dos páginas ofrece «Invitar usuario» ni la columna
  «Especialidades».
- Sin `serverless`, las dos páginas siguen con el api de Railway.
