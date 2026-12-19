export const SEMANTIC_VALIDOS = new Set([
  "success",
  "partial",
  "mapping_error",
  "not_found",
  "invalid_request",
  "invalid_response",
  "provider_auth_error",
  "rate_limited",
  "provider_busy",
  "provider_error",
]);

export function evaluarVigencia(consultaMostrada, cambio) {
  if (!consultaMostrada || !cambio || !cambio.valid) return false;
  return cambio.tipo === consultaMostrada.tipo && cambio.numero === consultaMostrada.numero;
}
