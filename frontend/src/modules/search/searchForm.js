export const DNI_LENGTH = 8;
export const RUC_LENGTH = 11;
export const MAX_DOCUMENT_LENGTH = 11;

const MENSAJE_VACIO = `Introduce tu DNI (${DNI_LENGTH} dígitos) o RUC (${RUC_LENGTH} dígitos).`;

function faltanDigitos(cantidad, documento) {
  const unidad = cantidad === 1 ? "dígito" : "dígitos";
  return `Te faltan ${cantidad} ${unidad} para completar ${documento}.`;
}

function resultado(valid, tipo, message, state, remaining) {
  return { valid, tipo, message, state, remaining };
}

export function resolverTipo(modo, numero) {
  if (modo === "dni") return "dni";
  if (modo === "ruc") return "ruc";
  if (numero.length === DNI_LENGTH) return "dni";
  if (numero.length === RUC_LENGTH) return "ruc";
  return null;
}

export function validarDocumento(modo, numero) {
  const modoNormalizado = modo === "dni" || modo === "ruc" ? modo : "auto";
  const valor = String(numero ?? "").trim();
  const tipoActual = modoNormalizado === "auto" ? null : modoNormalizado;
  const longitud = valor.length;

  if (valor === "") {
    return resultado(false, tipoActual, MENSAJE_VACIO, "empty", modoNormalizado === "ruc" ? RUC_LENGTH : DNI_LENGTH);
  }

  if (!/^\d+$/.test(valor)) {
    if (modoNormalizado === "dni") {
      return resultado(false, "dni", `El DNI debe contener exactamente ${DNI_LENGTH} dígitos.`, "invalid", 0);
    }
    if (modoNormalizado === "ruc") {
      return resultado(false, "ruc", `El RUC debe contener exactamente ${RUC_LENGTH} dígitos.`, "invalid", 0);
    }
    return resultado(false, null, "El documento debe contener solo dígitos.", "invalid", 0);
  }

  if (modoNormalizado === "dni") {
    if (longitud === DNI_LENGTH) {
      return resultado(true, "dni", `DNI válido · ${longitud}/${DNI_LENGTH}`, "valid", 0);
    }
    if (longitud < DNI_LENGTH) {
      const restantes = DNI_LENGTH - longitud;
      return resultado(false, "dni", faltanDigitos(restantes, "el DNI"), "incomplete", restantes);
    }
    return resultado(false, "dni", `El DNI debe contener exactamente ${DNI_LENGTH} dígitos.`, "invalid", 0);
  }

  if (modoNormalizado === "ruc") {
    if (longitud === RUC_LENGTH) {
      return resultado(true, "ruc", `RUC válido · ${longitud}/${RUC_LENGTH}`, "valid", 0);
    }
    if (longitud < RUC_LENGTH) {
      const restantes = RUC_LENGTH - longitud;
      return resultado(false, "ruc", faltanDigitos(restantes, "el RUC"), "incomplete", restantes);
    }
    return resultado(false, "ruc", `El RUC debe contener exactamente ${RUC_LENGTH} dígitos.`, "invalid", 0);
  }

  if (longitud === DNI_LENGTH) {
    return resultado(true, "dni", `DNI válido · ${longitud}/${DNI_LENGTH}`, "valid", 0);
  }
  if (longitud === RUC_LENGTH) {
    return resultado(true, "ruc", `RUC válido · ${longitud}/${RUC_LENGTH}`, "valid", 0);
  }
  if (longitud < DNI_LENGTH) {
    return resultado(false, null, `DNI: ${longitud}/${DNI_LENGTH} · RUC: ${longitud}/${RUC_LENGTH}`, "incomplete", DNI_LENGTH - longitud);
  }
  if (longitud > DNI_LENGTH && longitud < RUC_LENGTH) {
    const restantes = RUC_LENGTH - longitud;
    const unidad = restantes === 1 ? "dígito" : "dígitos";
    return resultado(false, null, `Te faltan ${restantes} ${unidad} para completar un RUC.`, "incomplete", restantes);
  }
  return resultado(false, null, `El documento no puede superar los ${RUC_LENGTH} dígitos.`, "invalid", 0);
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
  const errorEl = errorElement || (typeof document !== "undefined" ? document.getElementById("numero-error") : null);
  const ESTADOS_INPUT = ["input-state-incomplete", "input-state-valid", "input-state-invalid"];
  const ESTADOS_MENSAJE = ["is-empty", "is-incomplete", "is-valid", "is-error"];

  function actualizarContador() {
    const len = input.value.length;
    const target = modoActual === "ruc"
      ? RUC_LENGTH
      : modoActual === "dni"
        ? DNI_LENGTH
        : len > DNI_LENGTH
          ? RUC_LENGTH
          : DNI_LENGTH;
    counter.textContent = `${len}/${target}`;
  }

  function aplicarEstadoVisual(resultadoValidacion) {
    input.classList.remove(...ESTADOS_INPUT);
    const claseInput = {
      incomplete: "input-state-incomplete",
      valid: "input-state-valid",
      invalid: "input-state-invalid",
    }[resultadoValidacion.state];
    if (claseInput) input.classList.add(claseInput);

    input.setAttribute("aria-invalid", String(resultadoValidacion.state === "invalid"));

    if (errorEl) {
      errorEl.classList.remove("hidden", ...ESTADOS_MENSAJE);
      errorEl.classList.add(`is-${resultadoValidacion.state}`);
      errorEl.textContent = resultadoValidacion.message;
    }
  }

  function actualizarEstadoValidacion() {
    const resultadoValidacion = validarDocumento(modoActual, input.value);
    actualizarContador();
    aplicarEstadoVisual(resultadoValidacion);
    submitButton.disabled = ocupado || !resultadoValidacion.valid;
    return resultadoValidacion;
  }

  function normalizarEntrada() {
    const original = input.value;
    const limpio = original.replace(/\D/g, "").slice(0, MAX_DOCUMENT_LENGTH);
    if (limpio === original) return;

    const inicio = typeof input.selectionStart === "number" ? input.selectionStart : original.length;
    const digitosAntes = original.slice(0, inicio).replace(/\D/g, "").length;
    input.value = limpio;
    if (typeof input.setSelectionRange === "function") {
      const posicion = Math.min(digitosAntes, limpio.length);
      input.setSelectionRange(posicion, posicion);
    }
  }

  function sincronizarBotones() {
    buttons.forEach((btn) => {
      const activo = btn.dataset.mode === modoActual;
      btn.classList.toggle("active", activo);
      btn.setAttribute("aria-pressed", String(activo));
    });
  }

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      modoActual = btn.dataset.mode;
      sincronizarBotones();
      actualizarEstadoValidacion();
      input.focus();
    });
  });

  input.addEventListener("input", () => {
    normalizarEntrada();
    actualizarEstadoValidacion();
  });

  input.addEventListener("blur", () => {
    actualizarEstadoValidacion();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const resultadoValidacion = actualizarEstadoValidacion();
    if (!resultadoValidacion.valid) return;
    const numero = input.value.trim();

    ocupado = true;
    submitButton.disabled = true;
    submitButton.textContent = "Consultando...";
    try {
      await onSearch(resultadoValidacion.tipo, numero);
    } finally {
      ocupado = false;
      submitButton.textContent = "Consultar";
      actualizarEstadoValidacion();
    }
  });

  sincronizarBotones();
  actualizarEstadoValidacion();
}
