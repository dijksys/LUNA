export async function descargarReportePdf({ tipo, numero, normalized }) {
  const res = await fetch("/api/v1/reports/pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ normalized }),
  });

  if (!res.ok) {
    let mensaje = "No se pudo generar el reporte PDF.";
    try {
      const data = await res.json();
      if (data && data.error) mensaje = data.error;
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
      if (data && data.error) mensaje = data.error;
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
