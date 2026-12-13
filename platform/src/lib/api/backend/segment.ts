import { ApiError } from "@/lib/api/errors";

/**
 * Un id como segmento de una ruta del backend. `encodeURIComponent` deja `.` y
 * `..`, y `fetch` los resolvería como segmentos: un id así no es de nada.
 */
export function pathSegment(id: string): string {
  if (id === "." || id === "..") {
    throw new ApiError(404, "No encontramos lo que buscas.");
  }
  return encodeURIComponent(id);
}
