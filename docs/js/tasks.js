(function (global) {
  "use strict";

  const M = window.MPT;
  if (!M) return;

  const VIDEO_TIMEOUT_MS = 180000;
  const SVG_NS = "http://www.w3.org/2000/svg";

  /* ------------------------------------------------------------------ */
  /* Task helpers                                                         */
  /* ------------------------------------------------------------------ */

  M.getTaskId = function (task) {
    if (!task || typeof task !== "object") return "";
    return String(task.task_id || task.id || "");
  };

  M.findHistoryTask = function (id) {
    const tasks = (M.state.history && M.state.history.tasks) || [];
    for (const task of tasks) {
      if (M.getTaskId(task) === id) return task;
    }
    return null;
  };

  M.getTaskSubject = function (task) {
    if (!task || typeof task !== "object") return "Tarea sin datos";
    const params = task.params && typeof task.params === "object" ? task.params : {};
    const raw =
      params.video_subject ||
      task.video_subject ||
      task.subject ||
      task.video_script ||
      params.video_script ||
      "";
    const text = String(raw).trim();
    return text || "Tarea sin tema";
  };

  M.taskStateKind = function (task) {
    if (!task || typeof task !== "object") return "unknown";
    if (task.state === undefined || task.state === null || task.state === "") return "unknown";
    const n = Number(task.state);
    if (!Number.isFinite(n)) return "unknown";
    if (n === M.TASK_STATE_COMPLETE) return "complete";
    if (n === M.TASK_STATE_FAILED) return "failed";
    if (n === 4 || n === 0) return "processing";
    return "unknown";
  };

  M.isTerminalTask = function (task) {
    const kind = M.taskStateKind(task);
    return kind === "complete" || kind === "failed";
  };

  M.getTaskProgress = function (task) {
    const kind = M.taskStateKind(task);
    if (kind === "complete") return 100;
    const n = Number(task && task.progress);
    if (!Number.isFinite(n)) return 0;
    return Math.min(100, Math.max(0, Math.round(n)));
  };

  M.getSkippedStages = function (task) {
    const raw = task && task.generation_skipped_stages;
    const result = new Set();
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (typeof item === "string" && item.trim()) {
          result.add(item.trim().toLowerCase());
        }
      }
    }
    return result;
  };

  M.getActivity = function (task) {
    const raw = task && task.generation_activity;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return raw;
  };

  M.inferStageIndex = function (progress) {
    if (progress >= 50) return 6;
    if (progress >= 40) return 5;
    if (progress >= 30) return 4;
    if (progress >= 20) return 3;
    if (progress >= 10) return 2;
    if (progress >= 5) return 1;
    return 0;
  };

  M.resolveStageInfo = function (task) {
    const kind = M.taskStateKind(task);
    const progress = M.getTaskProgress(task);
    const activity = M.getActivity(task);
    const phase = typeof activity.phase === "string" ? activity.phase.toLowerCase() : "";
    const pipeline = typeof activity.pipeline_phase === "string" ? activity.pipeline_phase.toLowerCase() : "";
    const skipped = M.getSkippedStages(task);
    const isRemote = !!phase && M.REMOTE_MATERIAL_PHASES.indexOf(phase) !== -1;

    let activeIdx;
    if (isRemote) {
      activeIdx = 5;
    } else if (pipeline && M.PIPELINE_PHASE_TO_STAGE[pipeline] !== undefined) {
      activeIdx = M.PIPELINE_PHASE_TO_STAGE[pipeline];
    } else if (phase && M.PIPELINE_PHASE_TO_STAGE[phase] !== undefined) {
      activeIdx = M.PIPELINE_PHASE_TO_STAGE[phase];
    } else {
      activeIdx = M.inferStageIndex(progress);
    }

    if (kind === "complete") {
      return {
        kind: kind,
        stageIdx: 6,
        failedIdx: null,
        label: "Vídeo listo",
        stageLabel: "Renderizado",
        isRemote: false,
        phase: phase,
        skipped: skipped,
      };
    }

    if (kind === "failed") {
      const stageKey = task.failed_stage ? String(task.failed_stage).toLowerCase() : "";
      let failedIdx = M.FAILED_STAGE_INDEX[stageKey];
      if (typeof failedIdx !== "number") failedIdx = activeIdx;
      const stageLabel =
        M.FAILED_STAGE_LABELS[stageKey] ||
        (stageKey ? stageKey.replace(/_/g, " ") : M.STAGES[failedIdx].label);
      return {
        kind: kind,
        stageIdx: failedIdx,
        failedIdx: failedIdx,
        label: "Error en " + stageLabel,
        stageLabel: stageLabel,
        isRemote: isRemote,
        phase: phase,
        skipped: skipped,
      };
    }

    if (kind === "processing") {
      let label;
      if (phase === "queued") label = "En cola…";
      else if (isRemote) label = "Generando material con IA (proveedor remoto)…";
      else label = M.STAGES[activeIdx].activeLabel;
      return {
        kind: kind,
        stageIdx: activeIdx,
        failedIdx: null,
        label: label,
        stageLabel: M.STAGES[activeIdx].label,
        isRemote: isRemote,
        phase: phase,
        skipped: skipped,
      };
    }

    return {
      kind: "unknown",
      stageIdx: 0,
      failedIdx: null,
      label: "Estado desconocido",
      stageLabel: "",
      isRemote: false,
      phase: phase,
      skipped: skipped,
    };
  };

  /* ------------------------------------------------------------------ */
  /* Task rendering                                                       */
  /* ------------------------------------------------------------------ */

  M.setTaskBadge = function (kind, text) {
    const badge = M.el.taskStateBadge;
    badge.className = "state-badge state-" + kind;
    badge.textContent = text;
  };

  M.showPollNote = function (text) {
    M.el.taskPollNote.textContent = text;
    M.el.taskPollNote.classList.remove("hidden");
  };

  M.hidePollNote = function () {
    M.el.taskPollNote.textContent = "";
    M.el.taskPollNote.classList.add("hidden");
  };

  M.renderSteps = function (info) {
    const list = M.el.taskSteps;
    list.textContent = "";

    M.STAGES.forEach(function (stage, idx) {
      const skipKey = M.STAGE_SKIP_VALUE[idx];
      const isSkipped = !!(skipKey && info.skipped.has(skipKey));
      let state = "";
      if (info.kind === "complete") {
        state = isSkipped ? "skipped" : "done";
      } else if (info.kind === "failed") {
        if (idx === info.failedIdx) state = "failed";
        else if (isSkipped) state = "skipped";
        else if (idx < info.failedIdx) state = "done";
      } else if (info.kind === "processing") {
        if (isSkipped) state = "skipped";
        else if (idx < info.stageIdx) state = "done";
        else if (idx === info.stageIdx) state = "active";
      }

      const li = document.createElement("li");
      li.className = "step" + (state ? " " + state : "");
      li.dataset.stage = skipKey || "stage-" + idx;

      const dot = document.createElement("span");
      dot.className = "step-dot";
      dot.setAttribute("aria-hidden", "true");

      const label = document.createElement("span");
      label.textContent = stage.label;

      li.appendChild(dot);
      li.appendChild(label);
      list.appendChild(li);
    });
  };

  M.normalizeListText = function (value) {
    if (Array.isArray(value)) {
      return value
        .map(function (item) {
          return typeof item === "string" ? item.trim() : String(item == null ? "" : item).trim();
        })
        .filter(Boolean);
    }
    if (typeof value === "string" && value.trim()) return [value.trim()];
    return [];
  };

  M.renderActiveTask = function (task) {
    const el = M.el;
    if (!task || typeof task !== "object") return;
    const kind = M.taskStateKind(task);
    const progress = M.getTaskProgress(task);
    const info = M.resolveStageInfo(task);

    el.taskEmpty.classList.add("hidden");
    el.taskBody.classList.remove("hidden");
    el.taskProgressWrap.classList.remove("hidden");

    el.taskSubject.textContent = M.getTaskSubject(task);
    el.taskIdLabel.textContent = M.getTaskId(task) || M.state.currentTaskId || "";

    if (kind === "complete") M.setTaskBadge("complete", "Completado");
    else if (kind === "failed") M.setTaskBadge("failed", "Error");
    else if (kind === "processing") M.setTaskBadge("processing", "En proceso · " + progress + "%");
    else M.setTaskBadge("unknown", "Estado desconocido");

    el.taskStageLabel.textContent = info.label;
    el.taskPercent.textContent = progress + "%";
    el.taskProgressBar.style.width = progress + "%";
    el.taskProgressTrack.setAttribute("aria-valuenow", String(progress));
    el.taskProgressWrap.classList.toggle("is-processing", kind === "processing");
    el.taskProgressWrap.classList.toggle("is-failed", kind === "failed");
    el.taskProgressWrap.classList.toggle("is-complete", kind === "complete");

    M.renderSteps(info);

    if (M.state.pollErrors > 0) {
      /* Conserva la nota de reintento hasta que una consulta tenga éxito. */
    } else if (kind === "processing" && info.isRemote) {
      M.showPollNote(
        "Generación remota en curso. El proveedor de IA puede tardar varios minutos; el estado se actualiza automáticamente."
      );
    } else {
      M.hidePollNote();
    }

    let errorText = "";
    const rawError = task.error;
    if (rawError !== undefined && rawError !== null && String(rawError).trim()) {
      errorText = String(rawError).trim();
    }
    if (kind === "failed") {
      if (task.failed_stage) {
        const prefix = "Etapa con error: " + info.stageLabel;
        errorText = errorText ? prefix + " · " + errorText : prefix + ".";
      }
      if (!errorText) errorText = "La tarea falló sin mensaje de error.";
    }
    if (errorText) {
      el.taskError.textContent = errorText;
      el.taskError.classList.remove("hidden");
    } else {
      el.taskError.textContent = "";
      el.taskError.classList.add("hidden");
    }

    const warnings = M.normalizeListText(task.warnings);
    if (kind === "complete" && M.collectVideoUrls(task).length === 0) {
      warnings.push("La tarea terminó pero el backend no devolvió ninguna URL de vídeo.");
    }
    if (warnings.length) {
      el.taskWarnings.textContent = "Avisos: " + warnings.join(" · ");
      el.taskWarnings.classList.remove("hidden");
    } else {
      el.taskWarnings.textContent = "";
      el.taskWarnings.classList.add("hidden");
    }

    const script = typeof task.script === "string" ? task.script.trim() : "";
    if (script) {
      el.taskScript.textContent = script;
      el.taskScriptDetails.classList.remove("hidden");
    } else {
      el.taskScript.textContent = "";
      el.taskScriptDetails.classList.add("hidden");
    }

    if (kind === "complete") {
      M.startTaskMedia(task);
    }

    if (M.markHistoryActive) M.markHistoryActive();
  };

  M.setTaskLoading = function (taskId, subject) {
    const el = M.el;
    const known = M.findHistoryTask(taskId);
    const title = subject || (known ? M.getTaskSubject(known) : "") || "Cargando tarea…";

    el.taskEmpty.classList.add("hidden");
    el.taskBody.classList.remove("hidden");
    el.taskProgressWrap.className = "progress-block is-processing";
    el.taskSubject.textContent = title;
    el.taskIdLabel.textContent = taskId;
    M.setTaskBadge("processing", "Consultando…");
    el.taskStageLabel.textContent = "Cargando estado de la tarea…";
    el.taskPercent.textContent = "0%";
    el.taskProgressBar.style.width = "0%";
    el.taskProgressTrack.setAttribute("aria-valuenow", "0");
    el.taskSteps.textContent = "";
    el.taskError.textContent = "";
    el.taskError.classList.add("hidden");
    el.taskWarnings.textContent = "";
    el.taskWarnings.classList.add("hidden");
    el.taskScript.textContent = "";
    el.taskScriptDetails.classList.add("hidden");
    el.taskVideos.textContent = "";
    M.hidePollNote();
  };

  M.renderTaskFetchError = function (taskId, subject, err) {
    const el = M.el;
    M.clearMedia();
    const known = M.findHistoryTask(taskId);
    const title = subject || (known ? M.getTaskSubject(known) : "") || "Tarea seleccionada";

    el.taskEmpty.classList.add("hidden");
    el.taskBody.classList.remove("hidden");
    el.taskSubject.textContent = title;
    el.taskIdLabel.textContent = taskId;
    M.setTaskBadge("unknown", "Sin datos");
    el.taskProgressWrap.className = "progress-block hidden";
    el.taskSteps.textContent = "";
    el.taskError.textContent =
      "No se pudo cargar la tarea: " + ((err && err.message) || "error desconocido");
    el.taskError.classList.remove("hidden");
    el.taskWarnings.textContent = "";
    el.taskWarnings.classList.add("hidden");
    el.taskScript.textContent = "";
    el.taskScriptDetails.classList.add("hidden");
    M.hidePollNote();
  };

  M.resetTaskView = function () {
    const el = M.el;
    M.stopPolling();
    M.state.viewSeq += 1;
    M.state.currentTaskId = null;
    M.state.currentTask = null;
    M.state.pollErrors = 0;
    M.state.handledTerminalKey = null;
    M.clearMedia();

    el.taskEmpty.classList.remove("hidden");
    el.taskBody.classList.add("hidden");
    el.taskStateBadge.className = "state-badge hidden";
    el.taskStateBadge.textContent = "";
    el.taskSubject.textContent = "";
    el.taskIdLabel.textContent = "";
    el.taskProgressWrap.className = "progress-block hidden";
    el.taskStageLabel.textContent = "";
    el.taskPercent.textContent = "0%";
    el.taskProgressBar.style.width = "0%";
    el.taskProgressTrack.setAttribute("aria-valuenow", "0");
    el.taskSteps.textContent = "";
    el.taskError.textContent = "";
    el.taskError.classList.add("hidden");
    el.taskWarnings.textContent = "";
    el.taskWarnings.classList.add("hidden");
    el.taskScript.textContent = "";
    el.taskScriptDetails.classList.add("hidden");
    M.hidePollNote();
    if (M.markHistoryActive) M.markHistoryActive();
  };

  /* ------------------------------------------------------------------ */
  /* Media loading                                                        */
  /* ------------------------------------------------------------------ */

  M.collectVideoUrls = function (task) {
    function pick(value) {
      if (!Array.isArray(value)) return [];
      const out = [];
      for (const item of value) {
        let url = "";
        if (typeof item === "string") url = item.trim();
        else if (item && typeof item === "object") {
          url = String(item.url || item.video_url || item.path || "").trim();
        }
        if (url) out.push(url);
      }
      return out;
    }

    let list = pick(task && task.videos);
    if (!list.length) list = pick(task && task.combined_videos);
    const seen = new Set();
    const unique = [];
    for (const url of list) {
      if (seen.has(url)) continue;
      seen.add(url);
      unique.push(url);
    }
    return unique;
  };

  M.resolveMediaUrl = function (raw) {
    const url = String(raw || "").trim();
    if (!url) return "";
    if (/^(https?:|blob:|data:)/i.test(url)) return url;
    if (url.indexOf("//") === 0) return (global.location.protocol || "https:") + url;
    const base = M.getBaseUrl();
    if (!base) return url;
    try {
      if (url.charAt(0) === "/") return new URL(url, base).href;
      return new URL(url, base + "/").href;
    } catch (_) {
      return base + "/" + url.replace(/^\/+/, "");
    }
  };

  M.videoFilename = function (raw, index) {
    let name = "";
    try {
      const resolved = M.resolveMediaUrl(raw);
      const u = new URL(resolved, global.location.href);
      name = decodeURIComponent(u.pathname.split("/").pop() || "");
    } catch (_) {
      name = String(raw || "").split(/[?#]/)[0].split("/").pop() || "";
    }
    name = name.replace(/[^\w.\-]+/g, "_");
    if (!name || name === "." || name === "..") name = "video-" + (index + 1) + ".mp4";
    if (!/\.[a-z0-9]{2,5}$/i.test(name)) name += ".mp4";
    return name;
  };

  M.clearMedia = function () {
    M.state.mediaLoadSeq += 1;
    for (const url of M.state.objectUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch (_) {
        /* ignore */
      }
    }
    M.state.objectUrls = [];
    M.state.mediaKey = null;
    if (M.el.taskVideos) M.el.taskVideos.textContent = "";
  };

  function urlOrigin(url) {
    try {
      return new URL(url, global.location.href).origin;
    } catch (_) {
      return "";
    }
  }

  M.fetchMediaBlob = async function (rawUrl) {
    const resolved = M.resolveMediaUrl(rawUrl);
    if (!resolved) throw new M.ApiError("La URL del vídeo está vacía.", 0);

    const headers = {};
    const key = M.getApiKey();
    if (key) {
      const baseOrigin = urlOrigin(M.getBaseUrl());
      const targetOrigin = urlOrigin(resolved);
      if (!baseOrigin || !targetOrigin || baseOrigin === targetOrigin) {
        headers["x-api-key"] = key;
      }
    }

    const controller = new AbortController();
    const timer = global.setTimeout(function () {
      controller.abort();
    }, VIDEO_TIMEOUT_MS);

    try {
      let resp;
      try {
        resp = await fetch(resolved, { method: "GET", headers: headers, signal: controller.signal });
      } catch (err) {
        if (err && err.name === "AbortError") {
          throw new M.ApiError("La descarga del vídeo tardó demasiado (más de 3 minutos).", 0);
        }
        throw new M.ApiError(
          "No se pudo descargar el vídeo. Puede ser un problema de red o de CORS del backend.",
          0
        );
      }

      if (!resp.ok) {
        let detail = "";
        try {
          detail = await resp.text();
        } catch (_) {
          detail = "";
        }
        let message = "No se pudo descargar el vídeo (HTTP " + resp.status + ").";
        if (resp.status === 401 || resp.status === 403) {
          message =
            "El backend rechazó la descarga del vídeo (HTTP " +
            resp.status +
            "). Revisa la API key y CORS_ALLOWED_ORIGINS.";
        } else if (resp.status === 404) {
          message = "El archivo de vídeo ya no existe en el backend (HTTP 404).";
        } else if (resp.status === 429) {
          message = "El backend está limitando peticiones (HTTP 429). Prueba de nuevo en unos segundos.";
        } else if (resp.status >= 500) {
          message = "El backend falló al servir el vídeo (HTTP " + resp.status + ").";
        }
        if (resp.status !== 401 && resp.status !== 403 && detail && detail.length <= 180) {
          message += " " + detail.trim();
        }
        throw new M.ApiError(message, resp.status);
      }

      let blob;
      try {
        blob = await resp.blob();
      } catch (err) {
        if (err && err.name === "AbortError") {
          throw new M.ApiError("La descarga del vídeo tardó demasiado (más de 3 minutos).", resp.status);
        }
        throw new M.ApiError("El vídeo se cortó durante la descarga.", resp.status);
      }
      if (!blob || blob.size === 0) {
        throw new M.ApiError("El archivo de vídeo descargado está vacío.", resp.status);
      }
      return { blob: blob, resolved: resolved };
    } finally {
      global.clearTimeout(timer);
    }
  };

  function makeIcon(id) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "icon");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(SVG_NS, "use");
    use.setAttribute("href", "#" + id);
    svg.appendChild(use);
    return svg;
  }

  function makeActionLink(href, className, iconId, label, download) {
    const a = document.createElement("a");
    a.className = className;
    a.href = href;
    if (download) {
      a.download = download;
    } else {
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
    a.appendChild(makeIcon(iconId));
    const span = document.createElement("span");
    span.textContent = label;
    a.appendChild(span);
    return a;
  }

  function renderVideoFallback(frame, resolved, err) {
    frame.textContent = "";
    const box = document.createElement("div");
    box.className = "video-fallback";
    const message = document.createElement("span");
    message.textContent =
      "No se pudo cargar la vista previa integrada. " +
      ((err && err.message) || "Error al descargar el vídeo.");
    box.appendChild(message);
    if (resolved) {
      box.appendChild(
        makeActionLink(resolved, "btn btn-ghost btn-sm", "i-external", "Abrir vídeo directamente")
      );
    }
    frame.appendChild(box);
  }

  function loadVideoItem(rawUrl, index, seq, parts) {
    const filename = M.videoFilename(rawUrl, index);
    let resolved = "";
    try {
      resolved = M.resolveMediaUrl(rawUrl);
    } catch (_) {
      resolved = "";
    }

    Promise.resolve()
      .then(function () {
        return M.fetchMediaBlob(rawUrl);
      })
      .then(function (result) {
        if (seq !== M.state.mediaLoadSeq) return;
        let objectUrl;
        try {
          objectUrl = URL.createObjectURL(result.blob);
        } catch (_) {
          renderVideoFallback(
            parts.frame,
            result.resolved,
            new M.ApiError("Este navegador no permite crear una vista previa del vídeo.", 0)
          );
          return;
        }
        if (seq !== M.state.mediaLoadSeq) {
          try {
            URL.revokeObjectURL(objectUrl);
          } catch (_) {
            /* ignore */
          }
          return;
        }
        M.state.objectUrls.push(objectUrl);

        const video = document.createElement("video");
        video.controls = true;
        video.playsInline = true;
        video.preload = "metadata";
        video.src = objectUrl;
        video.setAttribute("playsinline", "");
        parts.frame.textContent = "";
        parts.frame.appendChild(video);

        parts.actions.textContent = "";
        parts.actions.appendChild(
          makeActionLink(objectUrl, "btn btn-primary btn-sm", "i-download", "Descargar", filename)
        );
        parts.actions.appendChild(
          makeActionLink(objectUrl, "btn btn-ghost btn-sm", "i-external", "Abrir")
        );
      })
      .catch(function (err) {
        if (seq !== M.state.mediaLoadSeq) return;
        renderVideoFallback(parts.frame, resolved, err);
      });
  }

  M.startTaskMedia = function (task) {
    const urls = M.collectVideoUrls(task);
    const taskId = M.getTaskId(task) || M.state.currentTaskId || "";
    const key = taskId + "|" + urls.join("|");
    if (M.state.mediaKey === key) return;

    M.clearMedia();
    M.state.mediaKey = key;
    if (!urls.length) return;

    const seq = M.state.mediaLoadSeq;
    const container = M.el.taskVideos;
    const aspect =
      task && task.params && task.params.video_aspect ? " · " + task.params.video_aspect : "";

    urls.forEach(function (rawUrl, index) {
      const item = document.createElement("article");
      item.className = "video-item";

      const head = document.createElement("div");
      head.className = "video-item-head";

      const title = document.createElement("span");
      title.className = "video-item-title";
      title.textContent = "Vídeo " + (index + 1) + aspect;

      const actions = document.createElement("div");
      actions.className = "video-item-actions";
      head.appendChild(title);
      head.appendChild(actions);

      const frame = document.createElement("div");
      frame.className = "video-frame";

      const loading = document.createElement("div");
      loading.className = "video-loading";
      const spinner = document.createElement("span");
      spinner.className = "spinner";
      spinner.setAttribute("aria-hidden", "true");
      const loadingText = document.createElement("span");
      loadingText.textContent = "Descargando vídeo para vista previa…";
      loading.appendChild(spinner);
      loading.appendChild(loadingText);
      frame.appendChild(loading);

      item.appendChild(head);
      item.appendChild(frame);
      container.appendChild(item);

      loadVideoItem(rawUrl, index, seq, { frame: frame, actions: actions });
    });
  };

  /* ------------------------------------------------------------------ */
  /* Polling and task view                                                */
  /* ------------------------------------------------------------------ */

  M.stopPolling = function () {
    if (M.state.pollTimer) {
      global.clearTimeout(M.state.pollTimer);
      M.state.pollTimer = null;
    }
  };

  M.schedulePoll = function (delay) {
    M.stopPolling();
    const wait = typeof delay === "number" ? delay : M.POLL_INTERVAL_MS;
    M.state.pollTimer = global.setTimeout(function () {
      M.state.pollTimer = null;
      M.pollTask();
    }, wait);
  };

  M.notifyTerminal = function (task, allowToast) {
    const kind = M.taskStateKind(task);
    if (kind !== "complete" && kind !== "failed") return;
    const id = M.getTaskId(task) || M.state.currentTaskId || "";
    const key = id + ":" + kind;
    const firstTime = M.state.handledTerminalKey !== key;
    M.state.handledTerminalKey = key;

    if (M.refreshHistory) M.refreshHistory({ reset: true, silent: true });

    if (!allowToast || !firstTime) return;
    if (kind === "complete") {
      M.toast("¡Vídeo listo! Ya puedes reproducirlo y descargarlo.", "success");
    } else {
      M.toast("La generación falló. Revisa el error en la tarjeta de la tarea.", "error");
    }
  };

  M.pollTask = async function () {
    const taskId = M.state.currentTaskId;
    const seq = M.state.viewSeq;
    if (!taskId) return;

    try {
      const task = await M.apiV1("/api/v1/tasks/" + encodeURIComponent(taskId));
      if (seq !== M.state.viewSeq || taskId !== M.state.currentTaskId) return;
      if (!task || typeof task !== "object") {
        throw new M.ApiError("El backend devolvió una tarea vacía.", 500);
      }
      M.state.pollErrors = 0;
      M.state.currentTask = task;
      M.renderActiveTask(task);
      if (M.isTerminalTask(task)) {
        M.notifyTerminal(task, true);
        return;
      }
      M.schedulePoll();
    } catch (err) {
      if (seq !== M.state.viewSeq || taskId !== M.state.currentTaskId) return;
      M.handlePollError(taskId, err);
    }
  };

  M.handlePollError = function (taskId, err) {
    const status = err && typeof err.status === "number" ? err.status : 0;
    const message = (err && err.message) || "Error de red.";

    if (status === 404) {
      M.stopPolling();
      M.resetTaskView();
      M.clearStoredViewedTask();
      M.toast("La tarea ya no existe en el backend (puede haberse borrado).", "warn");
      if (M.refreshHistory) M.refreshHistory({ reset: true, silent: true });
      return;
    }

    if (status === 401 || (status === 403 && /api key/i.test(message))) {
      M.stopPolling();
      M.state.pollErrors = 0;
      M.setConnectionState("auth_error", message);
      M.showPollNote("La API key ya no es válida. Abre «Conexión» y actualízala.");
      return;
    }

    if (status === 403) {
      M.stopPolling();
      M.state.pollErrors = 0;
      M.setConnectionState("offline", message);
      M.showPollNote("El backend rechazó este origen. Revisa CORS_ALLOWED_ORIGINS.");
      return;
    }

    M.state.pollErrors += 1;
    if (M.state.pollErrors > M.MAX_POLL_ERRORS) {
      M.stopPolling();
      M.showPollNote(
        "No se pudo seguir consultando la tarea tras varios intentos. Vuelve a abrirla desde el historial cuando el backend esté disponible."
      );
      if (status === 0 || status >= 500) {
        M.setConnectionState("offline", message);
      }
      M.toast("Se perdió la conexión al consultar el estado de la tarea.", "error");
      return;
    }

    const wait = Math.min(6000, M.POLL_INTERVAL_MS * (1 + M.state.pollErrors));
    M.showPollNote(
      "No se pudo consultar el estado (" +
        message +
        "). Reintentando (" +
        M.state.pollErrors +
        "/" +
        M.MAX_POLL_ERRORS +
        ")…"
    );
    M.schedulePoll(wait);
  };

  M.viewTask = async function (taskId, options) {
    const opts = options || {};
    const id = String(taskId || "").trim();
    if (!id) return;

    const seq = ++M.state.viewSeq;
    M.stopPolling();
    M.state.currentTaskId = id;
    M.state.currentTask = null;
    M.state.pollErrors = 0;
    M.state.handledTerminalKey = null;
    M.clearMedia();
    M.setTaskLoading(id, opts.subject || "");
    if (!opts.restore) M.setStoredViewedTask(id);
    if (M.markHistoryActive) M.markHistoryActive();

    try {
      const task = await M.apiV1("/api/v1/tasks/" + encodeURIComponent(id));
      if (seq !== M.state.viewSeq) return;
      if (!task || typeof task !== "object") {
        throw new M.ApiError("El backend devolvió una tarea vacía.", 500);
      }
      const actualId = M.getTaskId(task) || id;
      M.state.currentTaskId = actualId;
      M.state.currentTask = task;
      M.setStoredViewedTask(actualId);
      M.renderActiveTask(task);
      if (M.isTerminalTask(task)) {
        M.notifyTerminal(task, !!opts.notify);
      } else {
        M.schedulePoll();
      }
    } catch (err) {
      if (seq !== M.state.viewSeq) return;
      if (err && err.status === 404) {
        M.stopPolling();
        M.resetTaskView();
        M.clearStoredViewedTask();
        if (!opts.restore) M.toast("La tarea ya no existe en el backend.", "warn");
        if (M.refreshHistory) M.refreshHistory({ reset: true, silent: true });
        return;
      }
      if (err && (err.status === 401 || (err.status === 403 && /api key/i.test(err.message || "")))) {
        M.setConnectionState("auth_error", err.message);
      }
      M.renderTaskFetchError(id, opts.subject || "", err);
      if (!opts.restore) M.toast("No se pudo cargar la tarea.", "error");
    }
  };

  M.restoreViewedTask = function () {
    const id = M.storageGet(localStorage, M.KEYS.viewedTask);
    if (!id || M.state.currentTaskId) return;
    M.viewTask(id, { restore: true });
  };
})(window);
