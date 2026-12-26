# Plan: el límite por IP del link

Cómo se implementa el punto 2 de [la spec](./spec.md). El punto 1 (la vista sin
el nombre del paciente) ya va en #246.

## AWS WAF, no un contador en la tabla

API Gateway sólo limita por etapa, ruta o clave de API, y todos los pacientes
pasan por la clave de platform: su usage plan es un solo cupo para todos. El
límite por IP lo hace AWS WAF, con una web ACL regional asociada a la etapa de
la API (`infra/rate-limits.ts`).

Frente a contar en DynamoDB, con `ip-rate-limit.ts` de `users`:
- corta antes del gateway: la Lambda no se invoca y no lee la cita;
- no suma ítems a la tabla (se descartó `MANAGE_LINK_ATTEMPTS#<ip>`);
- sirve después para WIZ-44 y las rutas de auth con otra regla.

Lo que cuesta: unos 6 dólares al mes por cuenta (staging y producción), entre
la web ACL, la regla y los pedidos. Desde febrero de 2027, AWS cobra por
recurso protegido en lugar de por web ACL y regla, y queda parecido.

## La regla `ManageLinkPerIp`

- **Límite:** 30 pedidos por ventana de 60 segundos. WAF cuenta de forma
  aproximada, no exacta; para frenar abuso alcanza.
- **Qué rutas:** las que empiezan con `/api/booking/manage`, después de
  decodificar la URL, normalizar la ruta y pasarla a minúsculas, para que
  escribirla de otra forma no se salte la regla.
- **Qué IP:** la del header `x-real-ip` (`FORWARDED_IP`). Platform llama desde
  su servidor, así que la IP de origen es siempre la suya; la del paciente la
  reenvía en ese header (`platform/src/lib/api/backend/request.ts`). Es fiable
  porque el borde de platform lo sobrescribe. Una IP mal formada recibe 429 de
  inmediato (`MATCH`).
  - Sin el header, WAF no aplica la regla. Quien llama sin pasar por platform
    no tiene la clave y el gateway le responde 403. Pero si platform dejara de
    reenviarlo, el límite se apagaría sin aviso. Por eso otra regla,
    `ManageLinkWithoutPatientIp`, va antes y bloquea con 400 «La solicitud no
    es válida.» todo pedido al link sin `x-real-ip`: falla cerrado y se nota.
    La parte de platform lleva además el criterio «las llamadas del link
    reenvían `x-real-ip`».
- **IPv6:** WAF cuenta por dirección, no por red. Quien tiene un /64 puede
  cambiar de dirección en cada pedido; los límites de `users` ya agrupan por
  /64 (`ip-rate-limit.ts`). WAF no agrupa por prefijo, así que platform
  mandará en `x-real-ip` la dirección de la red /64 cuando sea IPv6 (sigue
  siendo una IP válida). Va en la parte de platform. Hasta entonces el abuso
  sólo cuesta Lambda y DynamoDB: no sirve para adivinar links.
- **Sin muestras de pedidos** (`sampledRequestsEnabled: false`): guardarían la
  clave de platform, los tokens de sesión y la IP del paciente. Si en staging
  hace falta mirar muestras, se activan un rato y se apagan.
- **Respuesta:** 429 con `{message: "Demasiados intentos. Intenta de nuevo en
  unos minutos."}`, el mismo mensaje que los límites de `users`, que pasa a
  `src/http/messages.ts`.
- La acción por defecto de la web ACL deja pasar todo lo demás.

## Sin verificar hasta staging

`pnpm test` sintetiza la web ACL, pero no comprueba que WAF bloquee de verdad.
Antes del release `backend-infra-*`, en staging:
1. El pedido 31 de una IP responde 429 y otra IP sigue pasando. Esto también
   confirma que WAF ve la ruta sin el nombre de la etapa delante; si no, la
   regla nunca coincide. La métrica `ManageLinkPerIp` de CloudWatch tiene que
   moverse.
2. Un pedido al link sin `x-real-ip` responde 400.
3. Con `x-real-ip: foo`, qué responde (se espera 429 de inmediato por
   `MATCH`); se ajusta el comentario si no.
4. Vercel pisa el `x-real-ip` del cliente: un `curl` a la página del link con
   `-H 'x-real-ip: 1.2.3.4'` llega al backend con la IP real. Si algún día se
   pone otro proxy delante de Vercel, `x-real-ip` sería la del proxy y todo el
   tráfico caería en pocas IPs.

## Partes

Una sola: la web ACL, las dos reglas y sus pruebas de síntesis.
