// Sin `server-only`: el middleware también lo usa, y ahí ese paquete falla.
// Leer el switch no expone nada; lo que importa es que `BACKEND` no lleva
// `NEXT_PUBLIC_` y no llega al navegador.
export function isServerlessBackend(): boolean {
  return process.env.BACKEND === "serverless";
}
