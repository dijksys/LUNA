export async function descargarReportePdf(tipo, numero) {
  const params = new URLSearchParams({ tipo, numero });
  const res = await fetch(`/api/v1/reports/pdf?${params.toString()}`);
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
