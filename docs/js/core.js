(function (global) {
  "use strict";

  const M = (global.MPT = global.MPT || {});
  const CFG = (global.MPT_PAGES_CONFIG = global.MPT_PAGES_CONFIG || {});

  M.CFG = CFG;

  M.KEYS = {
    baseUrl: "mpt.baseUrl",
    apiKey: "mpt.apiKey",
    remember: "mpt.rememberKey",
    viewedTask: "mpt.viewedTaskId",
  };

  M.TASK_STATE_COMPLETE = 1;
  M.TASK_STATE_FAILED = -1;
  M.POLL_INTERVAL_MS = 1500;
  M.MAX_POLL_ERRORS = 6;

  M.STAGES = [
    { label: "Preparación", activeLabel: "Preparando la tarea…" },
    { label: "Guion", activeLabel: "Redactando guion con IA…" },
    { label: "Palabras clave", activeLabel: "Generando palabras clave…" },
    { label: "Voz", activeLabel: "Generando la voz…" },
    { label: "Subtítulos", activeLabel: "Creando subtítulos…" },
    { label: "Materiales", activeLabel: "Buscando y descargando material…" },
    { label: "Renderizado", activeLabel: "Renderizando el vídeo…" },
  ];

  M.PIPELINE_PHASE_TO_STAGE = {
    preparing: 0,
    script: 1,
    terms: 2,
    audio: 3,
    subtitle: 4,
    materials: 5,
    rendering: 6,
    video: 6,
    scheduling: 0,
    webui_worker: 0,
    worker: 0,
    dequeue: 0,
  };

  M.REMOTE_MATERIAL_PHASES = [
    "submitting",
    "checking",
    "remote_queued",
    "generating",
    "generated",
    "downloading",
    "verifying",
  ];

  M.FAILED_STAGE_LABELS = {
    preflight: "Comprobación previa",
    preparing: "Preparación",
    script: "Guion",
    terms: "Palabras clave",
    audio: "Voz",
    subtitle: "Subtítulos",
    materials: "Materiales",
    rendering: "Renderizado",
    video: "Renderizado",
    pipeline: "Proceso general",
    scheduling: "Programación",
    webui_worker: "Worker de generación",
    worker: "Worker de generación",
    dequeue: "Cola de tareas",
  };

  M.FAILED_STAGE_INDEX = {
    preflight: 0,
    preparing: 0,
    script: 1,
    terms: 2,
    audio: 3,
    subtitle: 4,
    materials: 5,
    rendering: 6,
    video: 6,
    scheduling: 0,
    webui_worker: 0,
    worker: 0,
    dequeue: 0,
  };

  M.STAGE_SKIP_VALUE = ["", "", "terms", "", "subtitle", "", ""];

  M.CONN_BADGE = {
    unconfigured: { cls: "conn-unconfigured", text: "Sin backend" },
    checking: { cls: "conn-checking", text: "Comprobando…" },
    online: { cls: "conn-online", text: "Backend conectado" },
    offline: { cls: "conn-offline", text: "Backend sin conexión" },
    auth_error: { cls: "conn-auth", text: "API key requerida" },
  };

  M.ApiError = class ApiError extends Error {
    constructor(message, status, payload) {
      super(message);
      this.name = "ApiError";
      this.status = typeof status === "number" ? status : 0;
      this.payload = payload === undefined ? null : payload;
    }
  };

  M.el = {};

  M.state = {
    connection: "unconfigured",
    connectionMessage: "",
    submitting: false,
    currentTaskId: null,
    currentTask: null,
    viewSeq: 0,
    viewNotifyMissing: false,
    pollTimer: null,
    pollErrors: 0,
    handledTerminalKey: null,
    mediaKey: null,
    mediaLoadSeq: 0,
    objectUrls: [],
    historyRequestSeq: 0,
    history: {
      tasks: [],
      total: 0,
      page: 0,
      pageSize: 20,
      loading: false,
      error: "",
    },
  };

  /* ------------------------------------------------------------------ */
  /* Storage                                                            */
  /* ------------------------------------------------------------------ */

  M.storageGet = function (storage, key) {
    try {
      return storage.getItem(key) || "";
    } catch (_) {
      return "";
    }
  };

  M.storageSet = function (storage, key, value) {
    try {
      storage.setItem(key, value);
      return true;
    } catch (_) {
      return false;
    }
  };

  M.storageRemove = function (storage, key) {
    try {
      storage.removeItem(key);
    } catch (_) {
      /* ignore */
    }
  };

  M.normalizeBaseUrl = function (value) {
    let v = String(value || "").trim();
    if (!v) return "";
    if (!/^https?:\/\//i.test(v)) {
      const isLocal = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::|\/|$)/i.test(v);
      v = (isLocal ? "http://" : "https://") + v;
    }
    return v.replace(/\/+$/, "");
  };

  M.getStoredBaseUrl = function () {
    return M.storageGet(localStorage, M.KEYS.baseUrl);
  };

  M.getBaseUrl = function () {
    const stored = M.getStoredBaseUrl();
    const fallback = typeof CFG.defaultBaseUrl === "string" ? CFG.defaultBaseUrl : "";
    return M.normalizeBaseUrl(stored || fallback);
  };

  M.getApiKey = function () {
    return (
      M.storageGet(localStorage, M.KEYS.apiKey) ||
      M.storageGet(sessionStorage, M.KEYS.apiKey) ||
      ""
    );
  };

  M.getPageOrigin = function () {
    const origin = global.location && global.location.origin;
    if (!origin || origin === "null") return "https://TU_USUARIO.github.io";
    return origin;
  };

  M.setStoredViewedTask = function (id) {
    if (id) M.storageSet(localStorage, M.KEYS.viewedTask, id);
    else M.storageRemove(localStorage, M.KEYS.viewedTask);
  };

  M.clearStoredViewedTask = function () {
    M.storageRemove(localStorage, M.KEYS.viewedTask);
  };

  M.populateSettingsInputs = function () {
    const el = M.el;
    const defaultBase = typeof CFG.defaultBaseUrl === "string" ? CFG.defaultBaseUrl : "";
    el.settingsBaseUrl.value = M.getStoredBaseUrl() || defaultBase;
    let remember = true;
    try {
      remember = localStorage.getItem(M.KEYS.remember) !== "0";
    } catch (_) {
      remember = true;
    }
    el.settingsRemember.checked = remember;
    el.settingsApiKey.value = M.getApiKey();
    el.settingsApiKey.type = "password";
    el.toggleApiKeyBtn.textContent = "Mostrar";
    el.pageOrigin.textContent = M.getPageOrigin();
  };

  M.saveSettingsFromInputs = function () {
    const el = M.el;
    const base = M.normalizeBaseUrl(el.settingsBaseUrl.value);
    const key = el.settingsApiKey.value.trim();
    const remember = el.settingsRemember.checked;
    let stored = true;

    if (base) stored = M.storageSet(localStorage, M.KEYS.baseUrl, base) && stored;
    else M.storageRemove(localStorage, M.KEYS.baseUrl);

    stored = M.storageSet(localStorage, M.KEYS.remember, remember ? "1" : "0") && stored;

    if (key) {
      if (remember) {
        stored = M.storageSet(localStorage, M.KEYS.apiKey, key) && stored;
        M.storageRemove(sessionStorage, M.KEYS.apiKey);
      } else {
        M.storageRemove(localStorage, M.KEYS.apiKey);
        stored = M.storageSet(sessionStorage, M.KEYS.apiKey, key) && stored;
      }
    } else {
      M.storageRemove(localStorage, M.KEYS.apiKey);
      M.storageRemove(sessionStorage, M.KEYS.apiKey);
    }

    if (!stored) {
      M.toast("No se pudo guardar toda la configuración en este navegador.", "warn");
    }
    return { base: base, key: key, remember: remember };
  };

  /* ------------------------------------------------------------------ */
  /* DOM helpers                                                        */
  /* ------------------------------------------------------------------ */

  M.cacheDom = function () {
    const ids = [
      "connBadge", "connBadgeText", "openSettingsBtn",
      "backendNotice", "noticeTitle", "noticeText", "noticeQuickConnect",
      "quickBaseUrl", "quickConnectBtn", "noticeSettingsBtn", "retryConnBtn", "openGuideBtn",
      "videoForm", "video_subject", "video_language", "paragraph_number", "video_script",
      "video_terms", "generateScriptBtn", "generateTermsBtn", "video_script_prompt",
      "custom_system_prompt", "voice_name", "voice_rate", "voice_volume", "bgm_type",
      "bgm_volume", "subtitle_enabled", "subtitleSettings", "subtitle_position",
      "subtitle_display_mode", "subtitle_animation", "font_name", "font_size",
      "text_fore_color", "stroke_color", "stroke_width", "video_count",
      "video_clip_duration", "video_source", "video_concat_mode", "video_transition_mode",
      "video_clip_speed", "image_motion", "video_fit_mode", "custom_position", "n_threads",
      "match_materials_to_script", "video_music_prompt", "generateBtn", "fillExampleBtn",
      "activeTaskCard", "taskStateBadge", "taskEmpty", "taskBody", "taskSubject",
      "taskIdLabel", "copyTaskIdBtn", "taskProgressWrap", "taskStageLabel", "taskPercent",
      "taskProgressTrack", "taskProgressBar", "taskSteps", "taskPollNote", "taskError",
      "taskWarnings", "taskVideos", "taskScriptDetails", "taskScript",
      "refreshHistoryBtn", "historyList", "historyEmpty", "loadMoreBtn",
      "settingsModal", "closeSettingsBtn", "settingsBaseUrl", "settingsApiKey",
      "toggleApiKeyBtn", "settingsRemember", "settingsTestResult", "pageOrigin",
      "clearSettingsBtn", "testConnectionBtn", "saveSettingsBtn", "settingsGuide",
      "toastContainer",
    ];
    for (const id of ids) {
      M.el[id] = document.getElementById(id);
    }
  };

  M.fieldValue = function (id) {
    const node = M.el[id] || document.getElementById(id);
    return node ? node.value : "";
  };

  M.fieldChecked = function (id) {
    const node = M.el[id] || document.getElementById(id);
    return !!(node && node.checked);
  };

  M.clampNumber = function (value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };

  M.intValue = function (id, fallback, min, max) {
    const n = Number.parseInt(M.fieldValue(id), 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };

  M.numberValue = function (id, fallback, min, max) {
    return M.clampNumber(M.fieldValue(id), min, max, fallback);
  };

  M.clampProgress = function (value) {
    const n = Number.parseInt(value, 10);
    if (!Number.isFinite(n)) return 0;
    return Math.min(100, Math.max(0, n));
  };

  M.escapeHtml = function (str) {
    return String(str).replace(/[&<>"']/g, function (ch) {
      const map = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      };
      return map[ch];
    });
  };

  M.formatNumber = function (n) {
    if (!Number.isFinite(n)) return "";
    return String(Math.round(n * 100) / 100);
  };

  M.shortId = function (id) {
    const s = String(id || "");
    return s.length > 10 ? s.slice(0, 8) + "…" : s;
  };

  M.toast = function (message, type) {
    const kind = type || "info";
    const node = document.createElement("div");
    node.className = "toast toast-" + kind;
    node.textContent = String(message || "");
    M.el.toastContainer.appendChild(node);
    global.requestAnimationFrame(function () {
      node.classList.add("show");
    });
    global.setTimeout(function () {
      node.classList.remove("show");
      global.setTimeout(function () {
        node.remove();
      }, 260);
    }, 4800);
  };

  M.setButtonBusy = function (btn, busy, busyText) {
    if (!btn) return;
    if (busy) {
      if (!btn.dataset.originalHtml) btn.dataset.originalHtml = btn.innerHTML;
      btn.classList.add("is-loading");
      btn.disabled = true;
      btn.innerHTML =
        '<span class="spinner" aria-hidden="true"></span><span>' +
        M.escapeHtml(busyText || "Procesando…") +
        "</span>";
    } else {
      btn.disabled = false;
      btn.classList.remove("is-loading");
      if (btn.dataset.originalHtml) {
        btn.innerHTML = btn.dataset.originalHtml;
        delete btn.dataset.originalHtml;
      }
    }
  };

  M.markSubjectError = function (flag) {
    const field = M.el.video_subject.closest(".field");
    if (field) field.classList.toggle("has-error", !!flag);
  };

  /* ------------------------------------------------------------------ */
  /* HTTP layer                                                         */
  /* ------------------------------------------------------------------ */

  M.requestFromBase = async function (base, path, options) {
    const opts = options || {};
    const method = opts.method || "GET";
    const timeout = typeof opts.timeout === "number" ? opts.timeout : 20000;
    if (!base) throw new M.ApiError("Configura la URL del backend en «Conexión».", 0);

    const controller = new AbortController();
    const timer = global.setTimeout(function () {
      controller.abort();
    }, timeout);

    try {
      const headers = Object.assign({ Accept: "application/json" }, opts.headers || {});
      const key = opts.apiKey === undefined ? M.getApiKey() : opts.apiKey;
      if (key) headers["x-api-key"] = key;

      let body = opts.body;
      const isForm = typeof FormData !== "undefined" && body instanceof FormData;
      if (body !== undefined && body !== null && typeof body !== "string" && !isForm) {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify(body);
      }

      let resp;
      try {
        resp = await fetch(base + path, {
          method: method,
          headers: headers,
          body: body,
          signal: controller.signal,
        });
      } catch (err) {
        if (err && err.name === "AbortError") {
          throw new M.ApiError("El backend tardó demasiado en responder.", 0);
        }
        throw new M.ApiError(
          "No se pudo contactar con el backend. Revisa la URL, que esté encendido y que CORS_ALLOWED_ORIGINS permita este origen.",
          0
        );
      }

      const contentType = resp.headers.get("content-type") || "";
      let payload = null;
      let text = "";
      if (contentType.includes("application/json")) {
        try {
          payload = await resp.json();
        } catch (_) {
          payload = null;
        }
      } else {
        try {
          text = await resp.text();
        } catch (_) {
          text = "";
        }
      }

      if (!resp.ok) {
        let message =
          (payload && (payload.message || payload.detail)) ||
          text ||
          "Error HTTP " + resp.status + ".";
        if (typeof message !== "string") message = JSON.stringify(message);
        let friendly = message;

        if (resp.status === 401) {
          friendly = "API key inválida o ausente. Revisa la configuración de «Conexión».";
        } else if (resp.status === 403) {
          if (/cross-origin/i.test(message)) {
            friendly =
              "El backend rechazó este origen. Añade este origen a CORS_ALLOWED_ORIGINS en el backend.";
          } else if (/invalid api key/i.test(message)) {
            friendly = "API key inválida o ausente. Revisa «Conexión».";
          } else {
            friendly = "Acceso denegado por el backend (403): " + message;
          }
        } else if (resp.status === 404) {
          if (/task not found/i.test(message)) {
            friendly =
              "La tarea no existe en el backend (puede haberse borrado o reiniciado el servidor).";
          } else if (/not found/i.test(message)) {
            friendly =
              "No se encontró el recurso en el backend (HTTP 404). Verifica la URL del backend.";
          }
        } else if (resp.status === 429) {
          friendly =
            "La cola del backend está llena. Espera unos segundos e inténtalo de nuevo.";
        } else if (resp.status >= 500) {
          friendly = "Error del backend (" + resp.status + "): " + message;
        }
        throw new M.ApiError(friendly, resp.status, payload);
      }

      if (payload !== null) return payload;
      return text;
    } finally {
      global.clearTimeout(timer);
    }
  };

  M.requestRaw = function (path, options) {
    return M.requestFromBase(M.getBaseUrl(), path, options);
  };

  M.apiV1 = async function (path, options) {
    const res = await M.requestRaw(path, options);
    if (res && typeof res === "object" && "data" in res) return res.data;
    return res;
  };
})(window);
