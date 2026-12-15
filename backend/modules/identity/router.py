from .service import IdentityService


class IdentityRouter:
    def __init__(self, service: IdentityService) -> None:
        self.service = service

    def handle(self, query: dict):
        tipo = query.get("tipo", [""])[0].strip().lower()
        numero = query.get("numero", [""])[0].strip()
        result = self.service.consultar(tipo, numero)
        return result.get("status", 200), result

    def register(self, server) -> None:
        server.add_route("/api/v1/identity/consultar", self.handle)
        server.add_route("/api/consultar", self.handle)
