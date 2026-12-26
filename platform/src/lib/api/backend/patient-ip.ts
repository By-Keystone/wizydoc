// Sin `node:net`: el middleware también reenvía la IP, y ahí no existe.

const IPV4 =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const HEX_GROUP = /^[0-9a-f]{1,4}$/;

/** Los 8 grupos de una IPv6, o `undefined` si no es una. */
function ipv6Groups(value: string): string[] | undefined {
  const halves = value.split("::");
  if (halves.length > 2) return undefined;
  const partsOf = (half: string) => (half === "" ? [] : half.split(":"));
  const head = partsOf(halves[0]);
  const tail = halves.length === 2 ? partsOf(halves[1]) : [];
  // Una IPv4 al final ocupa los dos últimos grupos.
  const last = (halves.length === 2 ? tail : head).at(-1);
  const embedded = last && IPV4.test(last) ? last : undefined;
  if (embedded) {
    const octets = embedded.split(".").map(Number);
    const groups = [
      ((octets[0] << 8) | octets[1]).toString(16),
      ((octets[2] << 8) | octets[3]).toString(16),
    ];
    (halves.length === 2 ? tail : head).splice(-1, 1, ...groups);
  }
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return undefined;
  const groups = [...head, ...Array(missing).fill("0"), ...tail];
  return groups.every((group) => HEX_GROUP.test(group)) ? groups : undefined;
}

/**
 * La IP del navegador si es una IP, tal como llegó y sin espacios; si no,
 * `undefined`, y no se reenvía, como hace el backend. Una IPv4 mapeada en
 * IPv6 vuelve a ser IPv4.
 */
export function patientIp(raw: string): string | undefined {
  const value = raw.trim().toLowerCase();
  if (IPV4.test(value)) return value;
  const groups = value.includes(":") ? ipv6Groups(value) : undefined;
  if (!groups) return undefined;
  const numbers = groups.map((group) => Number.parseInt(group, 16));
  const isMapped =
    numbers.slice(0, 5).every((n) => n === 0) && numbers[5] === 0xffff;
  if (isMapped) {
    return [
      numbers[6] >> 8,
      numbers[6] & 0xff,
      numbers[7] >> 8,
      numbers[7] & 0xff,
    ].join(".");
  }
  return value;
}

/**
 * La IP como la cuenta el límite por IP de WAF en el link de autogestión: una
 * IPv6, en su red /64, porque quien tiene un /64 podría cambiar de dirección
 * en cada pedido. Sólo para esas llamadas: las demás llevan la IP completa,
 * que el registro guarda con la aceptación de los términos.
 */
export function rateLimitedIp(raw: string): string | undefined {
  const ip = patientIp(raw);
  const groups = ip?.includes(":") ? ipv6Groups(ip) : undefined;
  if (!groups) return ip;
  return `${groups
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(":")}::`;
}
