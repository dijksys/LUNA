import json
import socket
import time
import urllib.error
import urllib.parse
import urllib.request

from .base import IdentityProvider, ProviderResponse
from ...core.config import AppConfig


MAX_RESPONSE_BYTES = 2 * 1024 * 1024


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

    @staticmethod
    def _read_limited(resp):
        length_header = resp.headers.get("Content-Length") if getattr(resp, "headers", None) else None
        if length_header:
            try:
                if int(length_header) > MAX_RESPONSE_BYTES:
                    return None, "Respuesta del proveedor demasiado grande."
            except ValueError:
                pass
        raw = resp.read(MAX_RESPONSE_BYTES + 1)
        if len(raw) > MAX_RESPONSE_BYTES:
            return None, "Respuesta del proveedor demasiado grande."
        return raw, None

    def _fetch(self, tipo: str, numero: str):
        request, endpoint = self._build_request(tipo, numero)
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as resp:
                raw_bytes, size_error = self._read_limited(resp)
                if size_error:
                    return ProviderResponse(
                        status=502,
                        endpoint=endpoint,
                        raw=None,
                        error_code="invalid_response",
                        error_message=size_error,
                    )
                if not raw_bytes or not raw_bytes.strip():
                    return ProviderResponse(
                        status=502,
                        endpoint=endpoint,
                        raw=None,
                        error_code="invalid_response",
                        error_message="El proveedor devolvió una respuesta vacía.",
                    )
                try:
                    raw = json.loads(raw_bytes.decode("utf-8"))
                except (UnicodeDecodeError, json.JSONDecodeError):
                    return ProviderResponse(
                        status=502,
                        endpoint=endpoint,
                        raw=None,
                        error_code="invalid_response",
                        error_message="El proveedor devolvió un JSON inválido.",
                    )
                return ProviderResponse(status=resp.status, endpoint=endpoint, raw=raw)
        except urllib.error.HTTPError as exc:
            try:
                body_bytes = exc.read(MAX_RESPONSE_BYTES + 1)
                body = body_bytes[:MAX_RESPONSE_BYTES].decode("utf-8", errors="replace")
            except Exception:
                body = ""
            try:
                raw = json.loads(body) if body.strip() else {"error": "Respuesta de error vacía."}
            except Exception:
                raw = {"error": "Respuesta de error no JSON."}
            return ProviderResponse(status=exc.code, endpoint=endpoint, raw=raw)
        except urllib.error.URLError as exc:
            reason = getattr(exc, "reason", exc)
            if isinstance(reason, (socket.timeout, TimeoutError)) or "timed out" in str(reason).lower():
                return ProviderResponse(
                    status=502,
                    endpoint=endpoint,
                    raw=None,
                    error_code="provider_timeout",
                    error_message="El proveedor no respondió dentro del tiempo permitido.",
                )
            return ProviderResponse(
                status=502,
                endpoint=endpoint,
                raw=None,
                error_code="provider_connection_error",
                error_message="No se pudo conectar con el proveedor.",
            )
        except (socket.timeout, TimeoutError):
            return ProviderResponse(
                status=502,
                endpoint=endpoint,
                raw=None,
                error_code="provider_timeout",
                error_message="El proveedor no respondió dentro del tiempo permitido.",
            )
        except Exception:
            return ProviderResponse(
                status=502,
                endpoint=endpoint,
                raw=None,
                error_code="provider_error",
                error_message="No se pudo completar la consulta al proveedor.",
            )

    def fetch(self, tipo: str, numero: str) -> ProviderResponse:
        started = time.perf_counter()
        response = self._fetch(tipo, numero)
        response.provider_ms = round((time.perf_counter() - started) * 1000, 2)
        return response
