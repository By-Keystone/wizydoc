# La vista del link trae la sede

Cambia la respuesta de «ver» de [la spec del link](../appointment-self-management/spec.md)
(#245), que ya no se edita.

## Por qué

La página del link ofrece «Reservar otro horario» después de cancelar, con un
enlace al portal de reservas de la sede (`/clinic/<id>/create-appointment`).
Con el api de Railway la vista traía el id de la sede; la de backend-infra no,
así que la página no podría armar el enlace.

## Qué cambia

- La vista de la cita (la de «ver», cancelar y reprogramar) suma `clinicId`.
- No es un secreto: es el id que va en el link de reservas que el paciente ya
  usó.

## Criterios de aceptación

- Con el link se ve la sede de la cita, con su id.
