export class IdentityApiError extends Error {
  constructor(message, { kind = "http", status = 0, code = "unknown", details = null } = {}) {
    super(message);
    this.name = "IdentityApiError";
    this.kind = kind;
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function consultarIdentidad(tipo, numero, { signal } = {}) {
  let res;
  try {
    res = await fetch("/api/v1/identity/consultar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tipo, numero }),
      signal,
    });
  } catch (error) {
    if (error && error.name === "AbortError") {
      throw new IdentityApiError("Consulta cancelada.", { kind: "abort", code: "aborted" });
    }
    throw new IdentityApiError("No se pudo conectar con el servidor local de LUNA.", {
      kind: "network",
      code: "network_error",
    });
  }

  let payload;
  const contentType = res.headers.get("Content-Type") || "";
  if (!contentType.includes("application/json")) {
    throw new IdentityApiError("El servidor local devolvió una respuesta con formato inválido.", {
      kind: "format",
      status: res.status,
      code: "invalid_format",
    });
  }
  try {
    payload = await res.json();
  } catch (_) {
    throw new IdentityApiError("El servidor local devolvió un JSON malformado.", {
      kind: "format",
      status: res.status,
      code: "invalid_json_response",
    });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new IdentityApiError("El servidor local devolvió una respuesta inesperada.", {
      kind: "format",
      status: res.status,
      code: "invalid_response",
    });
  }

  if (res.ok || typeof payload.semantic_status === "string") {
    return payload;
  }

  const errorInfo = payload.error;
  const code = errorInfo && typeof errorInfo === "object" ? errorInfo.code : "http_error";
  const message = errorInfo && typeof errorInfo === "object"
    ? errorInfo.message
    : typeof errorInfo === "string"
      ? errorInfo
      : "El servidor local rechazó la solicitud.";
  throw new IdentityApiError(message || "El servidor local rechazó la solicitud.", {
    kind: "http",
    status: res.status,
    code: code || "http_error",
    details: errorInfo || null,
  });
}
