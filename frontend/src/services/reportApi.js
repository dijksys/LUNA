function extractError(data) {
  if (!data) return null;
  if (typeof data.error === "string") return data.error;
  if (data.error && typeof data.error === "object" && data.error.message) return data.error.message;
  if (typeof data.message === "string") return data.message;
  return null;
}

export async function descargarReportePdf({ tipo, numero, normalized, semantic_status }) {
  const res = await fetch("/api/v1/reports/pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ normalized, semantic_status }),
  });

  if (!res.ok) {
    let mensaje = "No se pudo generar el reporte PDF.";
    try {
      const data = await res.json();
      mensaje = extractError(data) || mensaje;
    } catch (_) {
      // Respuesta de error no JSON
    }
    throw new Error(mensaje);
  }

  const contentType = res.headers.get("Content-Type") || "";
  if (!contentType.includes("application/pdf")) {
    let mensaje = "El servidor no devolvió un archivo PDF válido.";
    try {
      const data = await res.json();
      mensaje = extractError(data) || mensaje;
    } catch (_) {
      // Respuesta no JSON
    }
    throw new Error(mensaje);
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = `reporte-${tipo}-${numero}.pdf`;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
