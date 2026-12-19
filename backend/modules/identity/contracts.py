from ...core.config import AppConfig


def _lookup(data, key: str):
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


class IdentityNormalizer:
    def __init__(self, config: AppConfig) -> None:
        self.data_root = config.provider_data_root
        self.maps = {"dni": config.dni_map, "ruc": config.ruc_map}

    def _resolve_data_root(self, raw) -> dict:
        data = raw
        if not self.data_root:
            return data if isinstance(data, dict) else {}
        for part in self.data_root.split("."):
            if not part:
                continue
            if not isinstance(data, dict) or part not in data:
                return {}
            data = data[part]
        return data if isinstance(data, dict) else {}

    def normalize(self, tipo: str, raw, numero: str) -> dict:
        data = self._resolve_data_root(raw)
        field_map = self.maps[tipo]
        fields = {}
        mappings = {}

        for canonical, aliases in field_map.items():
            fields[canonical] = None
            for alias in aliases:
                value = _lookup(data, alias)
                if not _is_empty(value):
                    fields[canonical] = value
                    mappings[canonical] = alias
                    break

        if tipo == "dni" and fields.get("dni") is None:
            fields["dni"] = numero
            mappings["dni"] = "computed"
        if tipo == "ruc" and fields.get("ruc") is None:
            fields["ruc"] = numero
            mappings["ruc"] = "computed"

        if tipo == "dni" and fields.get("nombreCompleto") is None:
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
        }

    def coverage(self, tipo: str, normalized: dict) -> dict:
        fields = normalized.get("fields") or {}
        mappings = normalized.get("mappings") or {}
        field_map = self.maps[tipo]
        total = len(field_map)
        mapped = 0
        missing = []
        for canonical in field_map:
            origin = mappings.get(canonical)
            supplied = origin not in (None, "computed") and not _is_empty(fields.get(canonical))
            if supplied:
                mapped += 1
            else:
                missing.append(canonical)
        percent = round((mapped / total) * 100, 2) if total else 0.0
        return {
            "mapped_fields": mapped,
            "total_fields": total,
            "coverage_percent": percent,
            "missing_fields": missing,
        }
