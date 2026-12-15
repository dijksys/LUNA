import json
import os
import urllib.error
import urllib.parse
import urllib.request


DEFAULT_MAPPINGS = {
    "dni": [
        ("dni", "MAP_DNI_DOCUMENTO", ["dni"]),
        ("nombres", "MAP_DNI_NOMBRES", ["nombres"]),
        ("apellidoPaterno", "MAP_DNI_APELLIDO_PATERNO", ["apellidoPaterno"]),
        ("apellidoMaterno", "MAP_DNI_APELLIDO_MATERNO", ["apellidoMaterno"]),
        ("nombreCompleto", "MAP_DNI_NOMBRE_COMPLETO", ["nombreCompleto"]),
        ("codVerifica", "MAP_DNI_COD_VERIFICA", ["codVerifica"]),
        ("codVerificaLetra", "MAP_DNI_COD_VERIFICA_LETRA", ["codVerificaLetra"]),
        ("foto", "MAP_DNI_FOTO", ["foto"]),
    ],
    "ruc": [
        ("ruc", "MAP_RUC_DOCUMENTO", ["ruc"]),
        ("razonSocial", "MAP_RUC_RAZON_SOCIAL", ["razonSocial"]),
        ("nombreComercial", "MAP_RUC_NOMBRE_COMERCIAL", ["nombreComercial"]),
        ("estado", "MAP_RUC_ESTADO", ["estado"]),
        ("condicion", "MAP_RUC_CONDICION", ["condicion"]),
        ("direccion", "MAP_RUC_DIRECCION", ["direccion"]),
        ("departamento", "MAP_RUC_DEPARTAMENTO", ["departamento"]),
        ("provincia", "MAP_RUC_PROVINCIA", ["provincia"]),
        ("distrito", "MAP_RUC_DISTRITO", ["distrito"]),
        ("ubigeo", "MAP_RUC_UBIGEO", ["ubigeo"]),
        ("telefonos", "MAP_RUC_TELEFONOS", ["telefonos"]),
        ("capital", "MAP_RUC_CAPITAL", ["capital"]),
    ],
}


def _split_aliases(raw: str, fallback: list) -> list:
    if not raw or not raw.strip():
        return list(fallback)
    return [item.strip() for item in raw.split(",") if item.strip()]


def _lookup(data: dict, key: str):
    if not isinstance(data, dict):
        return None
    if key in data:
        return data[key]
    current = data
    for part in key.split("."):
        if not isinstance(current, dict) or part not in current:
            return None
        current = current[part]
    return current


def _is_empty(value) -> bool:
    if value is None:
        return True
    if isinstance(value, str):
        return value.strip() == ""
    if isinstance(value, (list, dict)):
        return len(value) == 0
    return False


class IdentityProviderAdapter:
    def __init__(self) -> None:
        self.provider = os.getenv("PROVIDER_NAME", "desconocido").strip() or "desconocido"
        self.base_url = os.getenv("PROVIDER_BASE_URL", "").strip().rstrip("/")
        self.dni_path = os.getenv("PROVIDER_DNI_PATH", "/dni/{numero}").strip()
        self.ruc_path = os.getenv("PROVIDER_RUC_PATH", "/ruc/{numero}").strip()
        self.timeout = float(os.getenv("PROVIDER_TIMEOUT", "10") or "10")
        self.data_root = os.getenv("PROVIDER_DATA_ROOT", "").strip()
        self.auth_type = os.getenv("PROVIDER_AUTH_TYPE", "bearer").strip().lower()
        self.auth_key = os.getenv("PROVIDER_AUTH_KEY", "Authorization").strip()
        self.auth_prefix = os.getenv("PROVIDER_AUTH_PREFIX", "Bearer").strip()
        self.token = os.getenv("PROVIDER_TOKEN", "").strip()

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

        request = urllib.request.Request(url, headers=headers, method="GET")
        return request, path

    def _resolve_data_root(self, raw):
        data = raw
        if not self.data_root:
            return data
        for part in self.data_root.split("."):
            if not part:
                continue
            if not isinstance(data, dict) or part not in data:
                return {}
            data = data[part]
        return data if isinstance(data, dict) else {}

    def normalize(self, tipo: str, raw, numero: str) -> dict:
        data = self._resolve_data_root(raw)
        fields = {}
        mappings = {}

        for canonical, env_name, fallback in DEFAULT_MAPPINGS[tipo]:
            aliases = _split_aliases(os.getenv(env_name, ""), fallback)
            fields[canonical] = None
            for alias in aliases:
                value = _lookup(data, alias)
                if not _is_empty(value):
                    fields[canonical] = value
                    mappings[canonical] = alias
                    break

        if fields.get("dni") is None and tipo == "dni":
            fields["dni"] = numero
            mappings["dni"] = "computed"
        if fields.get("ruc") is None and tipo == "ruc":
            fields["ruc"] = numero
            mappings["ruc"] = "computed"

        foto_campo = None
        foto_src = None
        if tipo == "dni":
            foto_aliases = _split_aliases(os.getenv("MAP_DNI_FOTO", ""), ["foto"])
            for alias in foto_aliases:
                value = _lookup(data, alias)
                if not isinstance(value, str) or not value.strip():
                    continue
                candidate = value.strip()
                if candidate.startswith(("http://", "https://", "data:image/")):
                    foto_campo, foto_src = alias, candidate
                    break
                if len(candidate) > 500:
                    foto_campo = alias
                    foto_src = f"data:image/jpeg;base64,{candidate}"
                    break
            if foto_src:
                fields["foto"] = foto_src
                mappings["foto"] = foto_campo

            if fields.get("nombreCompleto") is None:
                partes = [
                    fields.get("nombres"),
                    fields.get("apellidoPaterno"),
                    fields.get("apellidoMaterno"),
                ]
                partes = [str(p).strip() for p in partes if not _is_empty(p)]
                if partes:
                    fields["nombreCompleto"] = " ".join(partes)
                    mappings["nombreCompleto"] = "computed"

        return {
            "tipo": tipo,
            "fields": fields,
            "mappings": mappings,
            "foto_campo": foto_campo,
            "foto_src": foto_src,
        }

    def query(self, tipo: str, numero: str) -> dict:
        request, endpoint = self._build_request(tipo, numero)
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as resp:
                raw = json.loads(resp.read().decode("utf-8"))
                status = resp.status
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")
            try:
                raw = json.loads(body)
            except Exception:
                raw = {"error": body}
            return {
                "status": exc.code,
                "provider": self.provider,
                "endpoint": endpoint,
                "raw": raw,
                "normalized": None,
            }
        except urllib.error.URLError as exc:
            return {
                "status": 502,
                "provider": self.provider,
                "endpoint": endpoint,
                "raw": {"error": f"Error de red: {exc.reason}"},
                "normalized": None,
            }
        except Exception as exc:
            return {
                "status": 502,
                "provider": self.provider,
                "endpoint": endpoint,
                "raw": {"error": str(exc)},
                "normalized": None,
            }

        return {
            "status": status,
            "provider": self.provider,
            "endpoint": endpoint,
            "raw": raw,
            "normalized": self.normalize(tipo, raw, numero),
        }
