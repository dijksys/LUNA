from ..identity.service import IdentityService
from .pdf_builder import build_report_pdf
from .templates import build_report_payload


def _error(code: str, message: str) -> dict:
    return {"error": {"code": code, "message": message}}


class ReportService:
    def __init__(self, identity_service: IdentityService) -> None:
        self.identity_service = identity_service

    @staticmethod
    def _pdf_response(tipo: str, fields: dict, semantic_status: str | None = None):
        result = {"normalized": {"tipo": tipo, "fields": fields}}
        if semantic_status:
            result["semantic_status"] = semantic_status
        pdf_bytes = build_report_pdf(build_report_payload(result))
        numero = "".join(ch for ch in str(fields.get(tipo, "")) if ch.isdigit()) or "documento"
        filename = f"reporte-{tipo}-{numero}.pdf"
        return 200, pdf_bytes, {
            "Content-Type": "application/pdf",
            "Content-Disposition": f'attachment; filename="{filename}"',
        }

    def generar_pdf_desde_datos(self, normalized, semantic_status: str | None = None):
        if semantic_status in (
            "mapping_error",
            "invalid_response",
            "invalid_request",
            "not_found",
            "provider_auth_error",
            "rate_limited",
            "provider_busy",
            "provider_error",
        ):
            return 400, _error(
                "report_not_available",
                "No hay datos normalizados suficientes para generar el reporte.",
            )
        if not isinstance(normalized, dict):
            return 400, _error("invalid_report_data", "Datos normalizados inválidos.")
        tipo = normalized.get("tipo")
        fields = normalized.get("fields")
        if tipo not in ("dni", "ruc") or not isinstance(fields, dict) or not fields:
            return 400, _error("invalid_report_data", "Datos normalizados inválidos: tipo o campos incompletos.")
        if not any(value not in (None, "", [], {}) for value in fields.values()):
            return 400, _error("invalid_report_data", "Datos normalizados inválidos: campos vacíos.")
        return self._pdf_response(tipo, fields, semantic_status)

    def generar_pdf(self, tipo: str, numero: str):
        result = self.identity_service.consultar(tipo, numero)
        semantic = result.get("semantic_status")
        normalized = result.get("normalized")

        if semantic == "invalid_request":
            return 400, _error("invalid_request", "Solicitud inválida: verifica el tipo y número de documento.")
        if semantic == "not_found":
            return 404, _error("not_found", "No se encontró información para el documento consultado.")
        if semantic == "provider_busy":
            return 503, _error(
                "provider_busy",
                "LUNA está procesando otras consultas. Inténtalo nuevamente en unos segundos.",
            )
        if semantic == "mapping_error":
            return 400, _error(
                "report_not_available",
                "No hay datos normalizados suficientes para generar el reporte.",
            )
        if semantic not in ("success", "partial") or normalized is None:
            return 502, _error("provider_error", "No se pudo obtener la información del proveedor.")
        return self.generar_pdf_desde_datos(normalized, semantic)
