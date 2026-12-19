export function resolverTipo(modo, numero) {
  if (modo === "dni") return "dni";
  if (modo === "ruc") return "ruc";
  if (numero.length === 8) return "dni";
  if (numero.length === 11) return "ruc";
  return null;
}

export function validarDocumento(modo, numero) {
  const valor = String(numero ?? "").trim();
  const generico = "Introduce un DNI de 8 dígitos o un RUC de 11 dígitos.";

  if (modo === "dni") {
    if (/^\d{8}$/.test(valor)) return { valid: true, tipo: "dni", message: "" };
    return { valid: false, tipo: "dni", message: "El DNI debe contener exactamente 8 dígitos." };
  }
  if (modo === "ruc") {
    if (/^\d{11}$/.test(valor)) return { valid: true, tipo: "ruc", message: "" };
    return { valid: false, tipo: "ruc", message: "El RUC debe contener exactamente 11 dígitos." };
  }
  if (/^\d{8}$/.test(valor)) return { valid: true, tipo: "dni", message: "" };
  if (/^\d{11}$/.test(valor)) return { valid: true, tipo: "ruc", message: "" };
  return { valid: false, tipo: null, message: generico };
}

export function initSearchForm({
  form,
  input,
  counter,
  buttons,
  submitButton,
  onSearch,
  errorElement = null,
}) {
  let modoActual = "auto";
  let ocupado = false;
  let tocado = false;
  const errorEl = errorElement || document.getElementById("numero-error");

  function actualizarContador() {
    const len = input.value.length;
    const target = modoActual === "ruc" ? 11 : modoActual === "dni" ? 8 : len > 8 ? 11 : 8;
    counter.textContent = `${len}/${target}`;
  }

  function actualizarEstadoValidacion() {
    const resultado = validarDocumento(modoActual, input.value);
    const mostrarError = !resultado.valid && (tocado || input.value.length > 0);
    if (errorEl) {
      errorEl.textContent = mostrarError ? resultado.message : "";
      errorEl.classList.toggle("hidden", !mostrarError);
    }
    input.setAttribute("aria-invalid", String(mostrarError));
    submitButton.disabled = ocupado || !resultado.valid;
    return resultado;
  }

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      buttons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      modoActual = btn.dataset.mode;
      tocado = true;
      actualizarContador();
      actualizarEstadoValidacion();
      input.focus();
    });
  });

  input.addEventListener("input", () => {
    input.value = input.value.replace(/\D/g, "");
    actualizarContador();
    actualizarEstadoValidacion();
  });

  input.addEventListener("blur", () => {
    tocado = true;
    actualizarEstadoValidacion();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    tocado = true;
    const resultado = actualizarEstadoValidacion();
    if (!resultado.valid) return;
    const numero = input.value.trim();

    ocupado = true;
    submitButton.disabled = true;
    submitButton.textContent = "Consultando...";
    try {
      await onSearch(resultado.tipo, numero);
    } finally {
      ocupado = false;
      submitButton.textContent = "Consultar";
      actualizarEstadoValidacion();
    }
  });

  actualizarContador();
  actualizarEstadoValidacion();
}
