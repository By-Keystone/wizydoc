# El nombre enmascarado en el correo de la cita reservada

- **Ticket:** el mismo que `docs/spec/booking-reserve/spec.md` (spec 3 del
  portal de reservas), a la que cambia.
- **Decidido por el humano el 9 de diciembre de 2026**, a partir de la
  revisión de seguridad de la spec 3.

## Qué cambia

La spec 3 manda el correo de confirmación con el nombre que escribió quien
reserva. Ese nombre lo escribe un anónimo y el correo sale a la dirección que
él elige, así que serviría para mandar un texto o un link desde el remitente
de WizyDoc («Hola, revisa tu pago en http://…»).

| Con la spec 3 | Con esta spec |
|---|---|
| «Hola, Lucía:» | «Hola, Lu*** To****:» |

- El correo saluda con el nombre y el apellido escritos, enmascarados: cada
  palabra conserva sus dos primeras letras y el resto se vuelve asteriscos,
  uno por letra.
- El formulario no cambia: el nombre y el apellido aceptan lo mismo que en la
  spec 3, y la ficha los guarda tal cual.

## Criterios de aceptación

- El correo lleva el nombre y el apellido escritos, enmascarados.
- Un nombre con un link llega al correo enmascarado, sin el link.
