export async function consultarIdentidad(tipo, numero) {
  const params = new URLSearchParams({ tipo, numero });
  const res = await fetch(`/api/v1/identity/consultar?${params.toString()}`);
  return res.json();
}
