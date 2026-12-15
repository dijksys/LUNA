from ..providers.base import IdentityProvider
from .contracts import IdentityNormalizer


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

    def consultar(self, tipo: str, numero: str) -> dict:
        error = self._validar(tipo, numero)
        if error:
            return {
                "status": 400,
                "provider": self.provider.provider_name,
                "endpoint": "",
                "raw": {"error": error},
                "normalized": None,
            }

        resp = self.provider.fetch(tipo, numero)
        normalized = None
        if 200 <= resp.status < 300:
            normalized = self.normalizer.normalize(tipo, resp.raw, numero)

        return {
            "status": resp.status,
            "provider": self.provider.provider_name,
            "endpoint": resp.endpoint,
            "raw": resp.raw,
            "normalized": normalized,
        }
