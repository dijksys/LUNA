from datetime import datetime, timezone
import time

from ..providers.base import IdentityProvider
from .contracts import IdentityNormalizer, _is_empty


ERROR_MESSAGES = {
    "invalid_request": "La solicitud no es válida.",
    "not_found": "No se encontró información para el documento consultado.",
    "provider_auth_error": "El proveedor rechazó la autenticación.",
    "rate_limited": "El proveedor limitó temporalmente las consultas.",
    "provider_error": "No se pudo obtener la información del proveedor.",
    "provider_timeout": "El proveedor no respondió dentro del tiempo permitido.",
    "provider_connection_error": "No se pudo conectar con el proveedor.",
    "provider_http_error": "El proveedor respondió con un error.",
    "invalid_response": "La respuesta del proveedor no es válida.",
    "mapping_error": "La respuesta del proveedor no contiene campos reconocibles con los alias configurados.",
}


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _error(code: str, message: str | None = None) -> dict:
    return {"code": code, "message": message or ERROR_MESSAGES.get(code, "Error controlado.")}


class IdentityService:
    def __init__(self, provider: IdentityProvider, normalizer: IdentityNormalizer) -> None:
        self.provider = provider
        self.normalizer = normalizer

    @staticmethod
    def _validar(tipo: str, numero: str) -> str:
        if tipo == "dni":
            if len(numero) != 8 or not numero.isdigit():
                return "El DNI debe contener exactamente 8 dígitos."
            return ""
        if tipo == "ruc":
            if len(numero) != 11 or not numero.isdigit():
                return "El RUC debe contener exactamente 11 dígitos."
            return ""
        return "El tipo debe ser dni o ruc."

    def _base_response(self, status: int, semantic_status: str, endpoint: str, requested_at: str) -> dict:
        return {
            "status": status,
            "semantic_status": semantic_status,
            "provider": self.provider.provider_name,
            "endpoint": endpoint,
            "requested_at": requested_at,
            "timings": {"provider_ms": 0.0, "luna_ms": 0.0},
            "normalization": None,
            "error": None,
            "raw": None,
            "normalized": None,
        }

    def _finalize(self, response: dict, luna_started: float) -> dict:
        response["timings"]["luna_ms"] = round((time.perf_counter() - luna_started) * 1000, 2)
        return response

    def consultar(self, tipo: str, numero: str) -> dict:
        requested_at = _utc_now_iso()
        luna_started = time.perf_counter()

        error_message = self._validar(tipo, numero)
        if error_message:
            response = self._base_response(400, "invalid_request", "", requested_at)
            response["error"] = _error("invalid_request", error_message)
            return self._finalize(response, luna_started)

        resp = self.provider.fetch(tipo, numero)
        luna_started = time.perf_counter()
        status = resp.status if isinstance(resp.status, int) and 100 <= resp.status <= 599 else 502
        provider_ms = float(resp.provider_ms or 0.0)

        response = self._base_response(status, "provider_error", resp.endpoint or "", requested_at)
        response["timings"]["provider_ms"] = round(max(0.0, provider_ms), 2)

        if resp.error_code:
            semantic = "invalid_response" if resp.error_code == "invalid_response" else "provider_error"
            response = self._base_response(status, semantic, resp.endpoint or "", requested_at)
            response["timings"]["provider_ms"] = round(max(0.0, provider_ms), 2)
            response["raw"] = resp.raw
            response["error"] = _error(resp.error_code, resp.error_message)
            return self._finalize(response, luna_started)

        if status == 404:
            response["semantic_status"] = "not_found"
            response["raw"] = resp.raw
            response["error"] = _error("not_found")
            return self._finalize(response, luna_started)

        if status in (401, 403):
            response["semantic_status"] = "provider_auth_error"
            response["raw"] = resp.raw
            response["error"] = _error("provider_auth_error")
            return self._finalize(response, luna_started)

        if status == 429:
            response["semantic_status"] = "rate_limited"
            response["raw"] = resp.raw
            response["error"] = _error("rate_limited")
            return self._finalize(response, luna_started)

        if status >= 500 or not 200 <= status < 300:
            response["semantic_status"] = "provider_error"
            response["raw"] = resp.raw
            response["error"] = _error("provider_http_error")
            return self._finalize(response, luna_started)

        if resp.raw is None or not isinstance(resp.raw, dict) or not resp.raw:
            response = self._base_response(502, "invalid_response", resp.endpoint or "", requested_at)
            response["timings"]["provider_ms"] = round(max(0.0, provider_ms), 2)
            response["error"] = _error("invalid_response")
            return self._finalize(response, luna_started)

        normalized = self.normalizer.normalize(tipo, resp.raw, numero)
        normalization = self.normalizer.coverage(tipo, normalized)
        response["raw"] = resp.raw
        response["normalized"] = normalized
        response["normalization"] = normalization

        if normalization["mapped_fields"] == 0:
            response["semantic_status"] = "mapping_error"
            response["error"] = _error("mapping_error")
            return self._finalize(response, luna_started)

        fields = normalized.get("fields") or {}
        mappings = normalized.get("mappings") or {}

        def supplier_field(canonical: str) -> bool:
            return (
                mappings.get(canonical) not in (None, "computed")
                and not _is_empty(fields.get(canonical))
            )

        if tipo == "dni":
            completo = supplier_field("nombreCompleto") or (
                supplier_field("nombres") and supplier_field("apellidoPaterno")
            )
        else:
            completo = supplier_field("razonSocial")

        response["semantic_status"] = "success" if completo else "partial"
        return self._finalize(response, luna_started)
