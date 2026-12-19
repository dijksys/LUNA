from .service import IdentityService


class IdentityRouter:
    def __init__(self, service: IdentityService) -> None:
        self.service = service

    def handle_get(self, query: dict):
        tipo = query.get("tipo", [""])[0].strip().lower()
        numero = query.get("numero", [""])[0].strip()
        result = self.service.consultar(tipo, numero)
        return result.get("status", 200), result

    def handle(self, query: dict):
        return self.handle_get(query)

    def handle_post(self, query: dict, payload):
        tipo = str(payload.get("tipo", "")).strip().lower() if isinstance(payload, dict) else ""
        numero = str(payload.get("numero", "")).strip() if isinstance(payload, dict) else ""
        result = self.service.consultar(tipo, numero)
        return result.get("status", 200), result

    def register(self, server) -> None:
        server.add_post_route("/api/v1/identity/consultar", self.handle_post)
        # GET heredado por compatibilidad temporal; el frontend usa POST.
        server.add_route("/api/v1/identity/consultar", self.handle_get)
        server.add_route("/api/consultar", self.handle_get)
