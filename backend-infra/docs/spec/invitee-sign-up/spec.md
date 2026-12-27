# El invitado que se registra por su cuenta

- **Ticket:** pendiente de crear en Linear (proyecto «Serverless migration -
  AWS»).
- **Sigue a** `docs/spec/user-invitations/spec.md` (#265), que no se edita.
- **Por qué:** invitar un correo lo deja en la cuenta de quien invita, aunque
  la persona nunca haya aceptado. Así se puede bloquear el correo de otra
  persona: alguien que no lo es invita `perez@gmail.com` desde su consultorio,
  y Pérez ya no puede registrarse por su cuenta, ni salir de esa cuenta (quitar
  a alguien está fuera de alcance). Railway se comporta igual.
- **Decidido por el humano el 26 de diciembre de 2026:**
  - **El registro libera al invitado.** Si una persona invitada nunca creó su
    contraseña y se registra por su cuenta, la invitación se anula: sale de la
    cuenta que la invitó y crea la suya. Quien ya creó su contraseña sigue
    donde está.
  - **Sin tope de invitaciones por cuenta,** como Railway. El enfriamiento de
    5 minutos sigue siendo por persona. Se acepta el riesgo de que una cuenta
    mande muchas invitaciones (riesgo conocido de la beta).

## Qué cambia en el registro

Un correo cuyo usuario tiene `PasswordPending` (invitado sin contraseña) cuenta
como un correo libre:

- **`POST /api/auth/sign-up/code`** manda el código, no el aviso «Intentaron
  crear una cuenta con tu correo».
- **`POST /api/auth/sign-up/confirm`**, con el código bueno:
  - borra lo del invitado: su usuario de Cognito, su ítem `USER`, sus
    membership y su invitación;
  - crea al usuario como cualquier registro nuevo, con un id nuevo y su propia
    cuenta.
- **Si lo invitan después de registrarse,** la invitación sigue la regla de
  siempre: un correo de otra cuenta responde 422.
- **Lo que pierde la cuenta que invitó:** esa persona desaparece de sus
  usuarios. Las citas que ya tenía como médico no se tocan: quedan con su id
  anterior, como las de un médico que deja de atender.
- **Si dos registros del mismo correo llegan a la vez,** sólo uno crea la
  cuenta, como hoy.

## Fuera de alcance

- Que la cuenta que invitó reciba un aviso.
- Rechazar la invitación desde el link («No soy yo»).

## Criterios de aceptación

- Un invitado sin contraseña que pide el código del registro recibe el código,
  no el aviso de cuenta existente.
- Al confirmar el registro, el invitado sin contraseña queda con su propia
  cuenta y ya no aparece en los usuarios de la cuenta que lo invitó.
- Su link de invitación ya no sirve después de registrarse.
- Un invitado que ya creó su contraseña sigue recibiendo el aviso de cuenta
  existente y no puede registrarse otra vez.
