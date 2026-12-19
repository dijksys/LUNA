export async function probarProveedor() {
  let res;
  try {
    res = await fetch("/api/v1/diagnostics/provider", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
  } catch (_) {
    throw new Error("No se pudo conectar con el servidor local de LUNA.");
  }

  let data;
  try {
    data = await res.json();
  } catch (_) {
    throw new Error("El servidor devolvió una respuesta de diagnóstico inválida.");
  }

  if (!res.ok) {
    const mensaje = data && data.error && data.error.message
      ? data.error.message
      : "No se pudo completar el diagnóstico del proveedor.";
    throw new Error(mensaje);
  }
  return data;
}

export function interpretarDiagnostico(data) {
  const estado = data && data.status ? data.status : "unknown";
  const autenticacion = data && data.authentication ? data.authentication : "unknown";
  const latencia = data && typeof data.latency_ms === "number" && Number.isFinite(data.latency_ms)
    ? ` · ${data.latency_ms.toFixed(2)} ms`
    : "";

  if (estado === "ok") {
    if (autenticacion === "accepted") {
      return { clase: "is-ok", texto: `Conectado${latencia} · Credenciales verificadas` };
    }
    return { clase: "is-ok", texto: `Conectado${latencia} · Autenticación no verificada` };
  }
  if (estado === "authentication_rejected" || autenticacion === "rejected") {
    return { clase: "is-error", texto: "Autenticación rechazada" };
  }
  if (estado === "not_found") {
    return { clase: "is-warn", texto: "Ruta de salud no disponible" };
  }
  if (estado === "timeout") {
    return { clase: "is-error", texto: "Timeout" };
  }
  if (estado === "connection_error") {
    return { clase: "is-error", texto: "Error de conexión" };
  }
  if (estado === "not_configured") {
    return { clase: "is-muted", texto: "Sin configurar" };
  }
  if (estado === "provider_error") {
    return { clase: "is-error", texto: "Error del proveedor" };
  }
  return { clase: "is-muted", texto: "Sin determinar" };
}
