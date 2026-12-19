// Al guardar un horario, 400 (horario inválido), 403 (no atiende en la sede) y
// 404 traen un mensaje en español que se puede mostrar tal cual.
export const STATUSES_WITH_MESSAGE = new Set([400, 403, 404]);
