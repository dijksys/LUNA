from .service import ReportService


class ReportRouter:
    def __init__(self, service: ReportService) -> None:
        self.service = service

    def handle_get(self, query: dict):
        tipo = query.get("tipo", [""])[0].strip().lower()
        numero = query.get("numero", [""])[0].strip()
        return self.service.generar_pdf(tipo, numero)

    def handle(self, query: dict):
        return self.handle_get(query)

    def handle_post(self, query: dict, payload):
        normalized = payload.get("normalized") if isinstance(payload, dict) else None
        semantic_status = payload.get("semantic_status") if isinstance(payload, dict) else None
        return self.service.generar_pdf_desde_datos(normalized, semantic_status)

    def register(self, server) -> None:
        server.add_route("/api/v1/reports/pdf", self.handle_get)
        server.add_post_route("/api/v1/reports/pdf", self.handle_post)
