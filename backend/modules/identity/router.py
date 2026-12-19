from .service import IdentityService


class IdentityRouter:
    def __init__(self, service: IdentityService) -> None:
        self.service = service

    @staticmethod
    def _respuesta(result: dict):
        status = result.get("status", 200)
        if result.get("semantic_status") == "provider_busy":
            return status, result, {"Retry-After": "2"}
        return status, result

    def handle_get(self, query: dict):
        tipo = query.get("tipo", [""])[0].strip().lower()
        numero = query.get("numero", [""])[0].strip()
        return self._respuesta(self.service.consultar(tipo, numero))

    def handle(self, query: dict):
        return self.handle_get(query)

    def handle_post(self, query: dict, payload):
        tipo = str(payload.get("tipo", "")).strip().lower() if isinstance(payload, dict) else ""
        numero = str(payload.get("numero", "")).strip() if isinstance(payload, dict) else ""
        return self._respuesta(self.service.consultar(tipo, numero))

    def register(self, server) -> None:
        server.add_post_route("/api/v1/identity/consultar", self.handle_post)
        # GET heredado por compatibilidad temporal; el frontend usa POST.
        server.add_route("/api/v1/identity/consultar", self.handle_get)
        server.add_route("/api/consultar", self.handle_get)
