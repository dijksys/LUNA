import json
import urllib.error
import urllib.parse
import urllib.request

from .base import IdentityProvider, ProviderResponse
from ...core.config import AppConfig


class ConfigurableHttpProvider(IdentityProvider):
    def __init__(self, config: AppConfig) -> None:
        self.provider_name = config.provider_name
        self.base_url = config.provider_base_url
        self.dni_path = config.provider_dni_path
        self.ruc_path = config.provider_ruc_path
        self.timeout = config.provider_timeout
        self.auth_type = config.provider_auth_type
        self.auth_key = config.provider_auth_key
        self.auth_prefix = config.provider_auth_prefix
        self.token = config.provider_token

    def _path_for(self, tipo: str) -> str:
        return self.dni_path if tipo == "dni" else self.ruc_path

    def _build_request(self, tipo: str, numero: str):
        path = self._path_for(tipo).replace("{numero}", urllib.parse.quote(numero, safe=""))
        url = path if path.startswith(("http://", "https://")) else f"{self.base_url}{path}"
        headers = {"Accept": "application/json"}
        auth_value = f"{self.auth_prefix} {self.token}".strip() if self.auth_prefix else self.token

        if self.auth_type == "bearer" and self.token:
            headers[self.auth_key or "Authorization"] = auth_value
        elif self.auth_type == "header" and self.token:
            headers[self.auth_key or "X-API-Key"] = auth_value
        elif self.auth_type == "query" and self.token:
            sep = "&" if "?" in url else "?"
            query = urllib.parse.urlencode({self.auth_key or "token": self.token})
            url = f"{url}{sep}{query}"

        return urllib.request.Request(url, headers=headers, method="GET"), path

    def fetch(self, tipo: str, numero: str) -> ProviderResponse:
        request, endpoint = self._build_request(tipo, numero)
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as resp:
                raw = json.loads(resp.read().decode("utf-8"))
                return ProviderResponse(status=resp.status, endpoint=endpoint, raw=raw)
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")
            try:
                raw = json.loads(body)
            except Exception:
                raw = {"error": body}
            return ProviderResponse(status=exc.code, endpoint=endpoint, raw=raw)
        except urllib.error.URLError as exc:
            return ProviderResponse(
                status=502,
                endpoint=endpoint,
                raw={"error": f"Error de red: {exc.reason}"},
            )
        except Exception as exc:
            return ProviderResponse(status=502, endpoint=endpoint, raw={"error": str(exc)})
