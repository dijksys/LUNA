from ..identity.service import IdentityService
from .pdf_builder import build_report_pdf
from .templates import build_report_payload


class ReportService:
    def __init__(self, identity_service: IdentityService) -> None:
        self.identity_service = identity_service

    def generar_pdf(self, tipo: str, numero: str):
        result = self.identity_service.consultar(tipo, numero)
        status = result.get("status")
        normalized = result.get("normalized")

        if status == 400:
            return 400, {"status": 400, "error": "Solicitud inválida: verifica el tipo y número de documento."}
        if status != 200 or normalized is None:
            if status == 404:
                return 404, {"status": 404, "error": "No se encontró información para el documento consultado."}
            return 502, {"status": 502, "error": "No se pudo obtener la información del proveedor."}

        payload = build_report_payload(result)
        pdf_bytes = build_report_pdf(payload)
        filename = f"reporte-{tipo}-{numero}.pdf"
        return 200, pdf_bytes, {
            "Content-Type": "application/pdf",
            "Content-Disposition": f'attachment; filename="{filename}"',
        }
