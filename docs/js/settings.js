(function (global) {
  "use strict";

  const M = window.MPT;
  if (!M) return;

  M.state.connectedBase = "";
  M.state.lastFocus = null;
  M.modalOpen = false;

  M.setConnectionState = function (kind, message) {
    const el = M.el;
    const state = M.CONN_BADGE[kind] || M.CONN_BADGE.unconfigured;
    M.state.connection = kind;
    M.state.connectionMessage = message || "";

    el.connBadge.className = "conn-badge " + state.cls;
    el.connBadgeText.textContent = state.text;

    const base = M.getBaseUrl();
    const online = kind === "online";
    el.backendNotice.classList.toggle("hidden", online);
    el.backendNotice.classList.toggle("notice-error", kind === "offline" || kind === "auth_error");

    el.noticeQuickConnect.classList.toggle("hidden", kind !== "unconfigured");
    el.noticeSettingsBtn.classList.toggle("hidden", kind === "unconfigured");
    el.retryConnBtn.classList.toggle("hidden", kind !== "offline" && kind !== "auth_error");
    el.openGuideBtn.classList.toggle("hidden", !online);
    if (el.quickBaseUrl && !el.quickBaseUrl.value) {
      el.quickBaseUrl.value = M.getStoredBaseUrl() || M.CFG.defaultBaseUrl || "";
    }

    if (kind === "online") {
      el.noticeTitle.textContent = "Backend conectado";
      el.noticeText.textContent = "";
      return;
    }

    if (kind === "checking") {
      el.noticeTitle.textContent = "Comprobando conexión…";
      el.noticeText.textContent = base
        ? "Contactando con " + base + ". Si el backend está despierto, la conexión se confirmará en unos segundos."
        : "Preparando la conexión con el backend…";
      return;
    }

    if (kind === "unconfigured") {
      el.noticeTitle.textContent = "Conecta tu backend MoneyPrinterTurbo";
      el.noticeText.textContent =
        "GitHub Pages solo aloja esta interfaz. La generación de vídeo ocurre en tu backend MoneyPrinterTurbo (local, Docker o en la nube). Al ser tuyo, no tiene límites de uso impuestos por esta app.";
      return;
    }

    if (kind === "auth_error") {
      el.noticeTitle.textContent = "El backend pide una API key válida";
      el.noticeText.textContent =
        (message || "El backend rechazó la API key.") +
        " Abre «Conexión» e introduce el valor de app.api_key de tu config.toml.";
      return;
    }

    el.noticeTitle.textContent = "No se pudo conectar con el backend";
    el.noticeText.textContent =
      (message || "El backend no respondió.") +
      (base ? " URL configurada: " + base + "." : "") +
      " Revisa que esté encendido, que la URL use HTTPS si esta página es HTTPS y que CORS_ALLOWED_ORIGINS incluya " +
      M.getPageOrigin() +
      ".";
  };

  M.showSettingsResult = function (kind, text) {
    const node = M.el.settingsTestResult;
    node.className = "alert alert-" + kind;
    node.textContent = text;
  };

  M.hideSettingsResult = function () {
    const node = M.el.settingsTestResult;
    node.className = "alert hidden";
    node.textContent = "";
  };

  M.checkConnection = async function (base, apiKey) {
    const target = M.normalizeBaseUrl(base);
    const started = Date.now();
    if (!target) {
      return { ok: false, kind: "unconfigured", message: "Falta la URL del backend." };
    }
    const keyOption = apiKey === undefined ? undefined : apiKey;

    try {
      await M.requestFromBase(target, "/ping", {
        apiKey: keyOption,
        timeout: 8000,
      });
    } catch (err) {
      return M.classifyConnectionError(err);
    }

    try {
      await M.requestFromBase(target, "/api/v1/tasks?page=1&page_size=1", {
        apiKey: keyOption,
        timeout: 15000,
      });
    } catch (err) {
      const result = M.classifyConnectionError(err);
      if (result.kind === "offline" && err && err.status >= 400) {
        result.message =
          "El backend respondió en /ping, pero la API de tareas falló: " + (err.message || "");
      }
      return result;
    }

    return { ok: true, kind: "online", message: "Conexión correcta", latency: Date.now() - started };
  };

  M.classifyConnectionError = function (err) {
    const status = err && typeof err.status === "number" ? err.status : 0;
    const msg = (err && err.message) || "No se pudo contactar con el backend.";
    if (status === 401 || /api key/i.test(msg) && status === 403) {
      return { ok: false, kind: "auth_error", message: msg, status: status };
    }
    if (status === 403 && /invalid api key/i.test(msg)) {
      return { ok: false, kind: "auth_error", message: msg, status: status };
    }
    return { ok: false, kind: "offline", message: msg, status: status };
  };

  M.openSettings = function () {
    M.populateSettingsInputs();
    M.hideSettingsResult();
    M.state.lastFocus = document.activeElement;
    M.el.settingsModal.classList.remove("hidden");
    document.body.classList.add("modal-open");
    M.modalOpen = true;
    global.setTimeout(function () {
      M.el.settingsBaseUrl.focus();
    }, 20);
  };

  M.closeSettings = function () {
    if (!M.modalOpen) return;
    M.el.settingsModal.classList.add("hidden");
    document.body.classList.remove("modal-open");
    M.modalOpen = false;
    if (M.state.lastFocus && typeof M.state.lastFocus.focus === "function") {
      M.state.lastFocus.focus();
    }
    M.state.lastFocus = null;
  };

  M.connectFlow = async function (options) {
    const opts = options || {};
    const base = M.getBaseUrl();
    const previous = M.state.connectedBase;

    if (previous && previous !== base) {
      if (M.stopPolling) M.stopPolling();
      if (M.resetTaskView) M.resetTaskView();
      M.clearStoredViewedTask();
      if (M.resetHistory) M.resetHistory();
    }
    M.state.connectedBase = base;

    if (!base) {
      M.setConnectionState("unconfigured");
      if (opts.notify) M.toast("No hay ninguna URL de backend configurada.", "info");
      return false;
    }

    M.setConnectionState("checking");
    const result = await M.checkConnection(base);
    if (result.ok) {
      M.setConnectionState("online");
      if (opts.notify) M.toast("Backend conectado correctamente.", "success");
      if (M.refreshHistory) M.refreshHistory({ reset: true });
      if (M.restoreViewedTask) M.restoreViewedTask();
      return true;
    }

    M.setConnectionState(result.kind, result.message);
    if (opts.notify) {
      M.toast(
        result.kind === "auth_error"
          ? "El backend pide una API key válida."
          : "No se pudo conectar con el backend.",
        "error"
      );
    }
    return false;
  };

  M.testSettingsConnection = async function () {
    const el = M.el;
    const base = M.normalizeBaseUrl(el.settingsBaseUrl.value);
    const key = el.settingsApiKey.value.trim();
    if (!base) {
      M.showSettingsResult("error", "Escribe la URL del backend antes de probar.");
      el.settingsBaseUrl.focus();
      return;
    }
    M.setButtonBusy(el.testConnectionBtn, true, "Probando…");
    M.hideSettingsResult();
    try {
      const result = await M.checkConnection(base, key);
      if (result.ok) {
        M.showSettingsResult(
          "success",
          "Conexión correcta (" + result.latency + " ms). /ping y /api/v1/tasks respondieron bien."
        );
      } else if (result.kind === "auth_error") {
        M.showSettingsResult(
          "error",
          "El backend responde, pero rechaza la API key. Revisa el valor de app.api_key en config.toml y vuelve a probar."
        );
      } else {
        M.showSettingsResult("error", result.message || "No se pudo conectar con el backend.");
      }
    } finally {
      M.setButtonBusy(el.testConnectionBtn, false);
    }
  };

  M.saveSettingsAndConnect = async function () {
    const el = M.el;
    const entered = M.normalizeBaseUrl(el.settingsBaseUrl.value);
    const saved = M.saveSettingsFromInputs();
    el.settingsBaseUrl.value = saved.base;
    M.hideSettingsResult();
    M.closeSettings();
    if (!entered) {
      M.stopPolling();
      if (M.resetTaskView) M.resetTaskView();
      M.clearStoredViewedTask();
      if (M.resetHistory) M.resetHistory();
      M.state.connectedBase = "";
      M.setConnectionState("unconfigured");
      M.toast("Datos borrados: no hay backend conectado.", "info");
      return;
    }
    await M.connectFlow({ notify: true });
  };

  M.clearAllSettings = function () {
    const keys = M.KEYS;
    M.storageRemove(localStorage, keys.baseUrl);
    M.storageRemove(localStorage, keys.apiKey);
    M.storageRemove(localStorage, keys.remember);
    M.storageRemove(sessionStorage, keys.apiKey);
    M.clearStoredViewedTask();
    M.populateSettingsInputs();
    M.hideSettingsResult();
    if (M.stopPolling) M.stopPolling();
    if (M.resetTaskView) M.resetTaskView();
    if (M.resetHistory) M.resetHistory();
    M.state.connectedBase = "";
    M.setConnectionState("unconfigured");
    M.toast("Configuración y datos locales borrados.", "info");
  };

  M.handleQuickConnect = async function () {
    const input = M.el.quickBaseUrl;
    const raw = input.value.trim();
    if (!raw) {
      M.toast("Escribe la URL de tu backend.", "warn");
      input.focus();
      return;
    }
    const base = M.normalizeBaseUrl(raw);
    const previous = M.getStoredBaseUrl();
    M.storageSet(localStorage, M.KEYS.baseUrl, base);
    input.value = base;
    if (previous && previous !== base) M.clearStoredViewedTask();
    M.setButtonBusy(M.el.quickConnectBtn, true, "Conectando…");
    try {
      await M.connectFlow({ notify: true });
    } finally {
      M.setButtonBusy(M.el.quickConnectBtn, false);
    }
  };

  M.retryConnection = async function () {
    M.setButtonBusy(M.el.retryConnBtn, true, "Reintentando…");
    try {
      await M.connectFlow({ notify: true });
    } finally {
      M.setButtonBusy(M.el.retryConnBtn, false);
    }
  };

  M.bindSettingsEvents = function () {
    const el = M.el;

    el.openSettingsBtn.addEventListener("click", M.openSettings);
    el.closeSettingsBtn.addEventListener("click", M.closeSettings);
    el.noticeSettingsBtn.addEventListener("click", M.openSettings);
    el.settingsModal.addEventListener("click", function (event) {
      if (event.target === el.settingsModal) M.closeSettings();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && M.modalOpen) M.closeSettings();
    });

    el.toggleApiKeyBtn.addEventListener("click", function () {
      const isPassword = el.settingsApiKey.type === "password";
      el.settingsApiKey.type = isPassword ? "text" : "password";
      el.toggleApiKeyBtn.textContent = isPassword ? "Ocultar" : "Mostrar";
    });

    el.testConnectionBtn.addEventListener("click", M.testSettingsConnection);
    el.saveSettingsBtn.addEventListener("click", M.saveSettingsAndConnect);
    el.clearSettingsBtn.addEventListener("click", function () {
      if (global.confirm("¿Borrar la URL, la API key y la tarea recordada de este navegador?")) {
        M.clearAllSettings();
      }
    });

    el.quickConnectBtn.addEventListener("click", M.handleQuickConnect);
    el.quickBaseUrl.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        M.handleQuickConnect();
      }
    });
    el.retryConnBtn.addEventListener("click", M.retryConnection);

    el.openGuideBtn.addEventListener("click", function () {
      M.openSettings();
      el.settingsGuide.open = true;
      global.setTimeout(function () {
        el.settingsGuide.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 60);
    });
  };
})(window);
