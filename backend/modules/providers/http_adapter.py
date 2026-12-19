from datetime import datetime, timezone
import json
import socket
import time
import urllib.error
import urllib.parse
import urllib.request

from .base import IdentityProvider, ProviderResponse
from ...core.config import AppConfig


MAX_RESPONSE_BYTES = 2 * 1024 * 1024


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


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
        self.health_path = config.provider_health_path
        self.health_auth_required = config.provider_health_auth_required

    def _path_for(self, tipo: str) -> str:
        return self.dni_path if tipo == "dni" else self.ruc_path

    def _apply_auth(self, url: str, headers: dict):
        auth_value = f"{self.auth_prefix} {self.token}".strip() if self.auth_prefix else self.token
        if self.auth_type == "bearer" and self.token:
            headers[self.auth_key or "Authorization"] = auth_value
        elif self.auth_type == "header" and self.token:
            headers[self.auth_key or "X-API-Key"] = auth_value
        elif self.auth_type == "query" and self.token:
            sep = "&" if "?" in url else "?"
            query = urllib.parse.urlencode({self.auth_key or "token": self.token})
            url = f"{url}{sep}{query}"
        return url, headers

    def _build_request(self, tipo: str, numero: str):
        path = self._path_for(tipo).replace("{numero}", urllib.parse.quote(numero, safe=""))
        url = path if path.startswith(("http://", "https://")) else f"{self.base_url}{path}"
        headers = {"Accept": "application/json"}
        url, headers = self._apply_auth(url, headers)
        return urllib.request.Request(url, headers=headers, method="GET"), path

    def _build_health_request(self):
        path = self.health_path
        url = path if path.startswith(("http://", "https://")) else f"{self.base_url}{path}"
        headers = {"Accept": "application/json"}
        url, headers = self._apply_auth(url, headers)
        return urllib.request.Request(url, headers=headers, method="GET")

    def diagnose_health(self) -> dict:
        checked_at = _utc_now_iso()
        if not self.health_path:
            return {
                "status": "not_configured",
                "provider": self.provider_name,
                "connection": "unknown",
                "authentication": "unknown",
                "http_status": None,
                "latency_ms": None,
                "checked_at": checked_at,
                "message": "El proveedor no tiene una ruta de salud configurada.",
            }

        started = time.perf_counter()
        try:
            request = self._build_health_request()
            with urllib.request.urlopen(request, timeout=self.timeout) as resp:
                http_status = resp.status
            latency = round((time.perf_counter() - started) * 1000, 2)
            auth_state = "unknown"
            if self.health_auth_required and self.auth_type != "none" and self.token:
                auth_state = "accepted"
            return {
                "status": "ok",
                "provider": self.provider_name,
                "connection": "reachable",
                "authentication": auth_state,
                "http_status": http_status,
                "latency_ms": latency,
                "checked_at": checked_at,
                "message": "El proveedor respondió correctamente.",
            }
        except urllib.error.HTTPError as exc:
            latency = round((time.perf_counter() - started) * 1000, 2)
            if exc.code in (401, 403):
                status = "authentication_rejected"
                auth_state = "rejected"
                message = "El proveedor rechazó la autenticación."
            elif exc.code == 404:
                status = "not_found"
                auth_state = "unknown"
                message = "La ruta de salud no está disponible en el proveedor."
            else:
                status = "provider_error"
                auth_state = "unknown"
                message = "El proveedor respondió con un error."
            return {
                "status": status,
                "provider": self.provider_name,
                "connection": "reachable",
                "authentication": auth_state,
                "http_status": exc.code,
                "latency_ms": latency,
                "checked_at": checked_at,
                "message": message,
            }
        except urllib.error.URLError as exc:
            latency = round((time.perf_counter() - started) * 1000, 2)
            reason = getattr(exc, "reason", exc)
            if isinstance(reason, (socket.timeout, TimeoutError)) or "timed out" in str(reason).lower():
                status = "timeout"
                message = "El proveedor no respondió dentro del tiempo permitido."
            else:
                status = "connection_error"
                message = "No se pudo conectar con el proveedor."
            return {
                "status": status,
                "provider": self.provider_name,
                "connection": "unreachable",
                "authentication": "unknown",
                "http_status": None,
                "latency_ms": latency,
                "checked_at": checked_at,
                "message": message,
            }
        except (socket.timeout, TimeoutError):
            latency = round((time.perf_counter() - started) * 1000, 2)
            return {
                "status": "timeout",
                "provider": self.provider_name,
                "connection": "unreachable",
                "authentication": "unknown",
                "http_status": None,
                "latency_ms": latency,
                "checked_at": checked_at,
                "message": "El proveedor no respondió dentro del tiempo permitido.",
            }
        except Exception:
            latency = round((time.perf_counter() - started) * 1000, 2)
            return {
                "status": "connection_error",
                "provider": self.provider_name,
                "connection": "unreachable",
                "authentication": "unknown",
                "http_status": None,
                "latency_ms": latency,
                "checked_at": checked_at,
                "message": "No se pudo conectar con el proveedor.",
            }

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
