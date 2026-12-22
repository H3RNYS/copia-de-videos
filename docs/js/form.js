(function (global) {
  "use strict";

  const M = window.MPT;
  if (!M) return;

  const PAID_SOURCE_CONFIRM = {
    aigei: {
      flag: "confirm_aigei_charge",
      label: "Aigei",
      detail: "Aigei puede cobrar monedas de tu cuenta para descargar sus vídeos.",
    },
    modelflare: {
      flag: "confirm_modelflare_charge",
      label: "Modelflare",
      detail: "Modelflare puede crear tareas de generación de vídeo de pago.",
    },
    hiapi: {
      flag: "confirm_hiapi_charge",
      label: "HiAPI",
      detail: "HiAPI puede crear tareas de generación de vídeo de pago.",
    },
    yir: {
      flag: "confirm_yir_charge",
      label: "Yir",
      detail: "Yir puede crear tareas de generación de vídeo de pago.",
    },
    imagineart: {
      flag: "confirm_imagineart_charge",
      label: "ImagineArt",
      detail: "ImagineArt puede crear tareas de generación de vídeo de pago.",
    },
  };

  function initRangeOutputs() {
    const ranges = document.querySelectorAll('input[type="range"][data-output]');
    ranges.forEach(function (input) {
      const output = document.getElementById(input.dataset.output);
      const update = function () {
        const n = Number(input.value);
        if (output) output.textContent = M.formatNumber(n);
      };
      update();
      input.addEventListener("input", update);
    });
  }

  function syncSubtitleSettings() {
    const enabled = M.fieldChecked("subtitle_enabled");
    M.el.subtitleSettings.classList.toggle("hidden", !enabled);
  }

  function getSelectedAspect() {
    const checked = document.querySelector('input[name="video_aspect"]:checked');
    return checked ? checked.value : "9:16";
  }

  M.collectScriptPayload = function () {
    return {
      video_subject: M.fieldValue("video_subject").trim(),
      video_language: M.fieldValue("video_language"),
      paragraph_number: M.intValue("paragraph_number", 1, 1, 10),
      video_script_prompt: M.fieldValue("video_script_prompt").trim(),
      custom_system_prompt: M.fieldValue("custom_system_prompt").trim(),
    };
  };

  M.collectTermsPayload = function () {
    return {
      video_subject: M.fieldValue("video_subject").trim(),
      video_script: M.fieldValue("video_script").trim(),
      amount: 5,
      match_materials_to_script: M.fieldChecked("match_materials_to_script"),
    };
  };

  M.buildVideoPayload = function () {
    const subject = M.fieldValue("video_subject").trim();
    const script = M.fieldValue("video_script").trim();
    const terms = M.fieldValue("video_terms").trim();

    const payload = {
      video_subject: subject,
      video_script: script,
      video_language: M.fieldValue("video_language"),
      paragraph_number: M.intValue("paragraph_number", 1, 1, 10),
      voice_name: M.fieldValue("voice_name").trim() || "es-ES-ElviraNeural-Female",
      voice_rate: M.numberValue("voice_rate", 1, 0.5, 2),
      voice_volume: M.numberValue("voice_volume", 1, 0.2, 2),
      bgm_type: M.fieldValue("bgm_type"),
      bgm_volume: M.numberValue("bgm_volume", 0.2, 0, 0.5),
      subtitle_enabled: M.fieldChecked("subtitle_enabled"),
      subtitle_position: M.fieldValue("subtitle_position") || "bottom",
      subtitle_display_mode: M.fieldValue("subtitle_display_mode") || "sentence",
      subtitle_animation: M.fieldValue("subtitle_animation") || "none",
      font_name: M.fieldValue("font_name") || "STHeitiMedium.ttc",
      font_size: M.intValue("font_size", 60, 1, 500),
      text_fore_color: M.fieldValue("text_fore_color") || "#FFFFFF",
      stroke_color: M.fieldValue("stroke_color") || "#000000",
      stroke_width: M.numberValue("stroke_width", 1.5, 0, 20),
      video_aspect: getSelectedAspect(),
      video_count: M.intValue("video_count", 1, 1, 5),
      video_clip_duration: M.intValue("video_clip_duration", 5, 1, 15),
      video_source: M.fieldValue("video_source") || "pexels",
      video_concat_mode: M.fieldValue("video_concat_mode") || "random",
      video_clip_speed: M.numberValue("video_clip_speed", 1, 0.5, 2),
      image_motion: M.fieldValue("image_motion") || "zoom",
      video_fit_mode: M.fieldValue("video_fit_mode") || "cover",
      custom_position: M.numberValue("custom_position", 70, 0, 100),
      n_threads: M.intValue("n_threads", 2, 1, 16),
      match_materials_to_script: M.fieldChecked("match_materials_to_script"),
    };

    if (terms) payload.video_terms = terms;
    const transition = M.fieldValue("video_transition_mode");
    if (transition) payload.video_transition_mode = transition;
    const scriptPrompt = M.fieldValue("video_script_prompt").trim();
    if (scriptPrompt) payload.video_script_prompt = scriptPrompt;
    const systemPrompt = M.fieldValue("custom_system_prompt").trim();
    if (systemPrompt) payload.custom_system_prompt = systemPrompt;
    const musicPrompt = M.fieldValue("video_music_prompt").trim();
    if (musicPrompt) payload.video_music_prompt = musicPrompt;

    return payload;
  };

  function requireSubject() {
    const subject = M.fieldValue("video_subject").trim();
    if (subject) {
      M.markSubjectError(false);
      return subject;
    }
    M.markSubjectError(true);
    M.el.video_subject.focus();
    M.toast("Escribe el tema del vídeo antes de continuar.", "warn");
    return "";
  }

  function requireBaseUrl() {
    if (M.getBaseUrl()) return true;
    M.setConnectionState("unconfigured");
    M.toast("Configura la URL de tu backend en «Conexión» para continuar.", "warn");
    M.openSettings();
    return false;
  }

  function markRequestSuccess() {
    if (M.state.connection !== "online") {
      M.setConnectionState("online");
      if (M.refreshHistory) M.refreshHistory({ reset: true, silent: true });
    }
  }

  function reportRequestError(err) {
    const status = err && typeof err.status === "number" ? err.status : 0;
    const message = (err && err.message) || "No se pudo completar la solicitud.";
    if (status === 401 || (status === 403 && /api key/i.test(message))) {
      M.setConnectionState("auth_error", message);
    } else if (status === 403 || status === 0) {
      M.setConnectionState("offline", message);
    }
    return message;
  }

  function setSubmitting(busy) {
    M.state.submitting = !!busy;
    M.setButtonBusy(M.el.generateBtn, !!busy, "Generando…");
    M.el.fillExampleBtn.disabled = !!busy;
    M.el.generateScriptBtn.disabled = !!busy;
    M.el.generateTermsBtn.disabled = !!busy;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (M.state.submitting) return;

    const subject = requireSubject();
    if (!subject) return;
    if (!requireBaseUrl()) return;

    let payload;
    try {
      payload = M.buildVideoPayload();
    } catch (err) {
      M.toast((err && err.message) || "Revisa los campos del formulario.", "error");
      return;
    }

    const paid = PAID_SOURCE_CONFIRM[payload.video_source];
    if (paid) {
      const text =
        "Has elegido la fuente «" +
        paid.label +
        "». " +
        paid.detail +
        " ¿Quieres continuar y autorizar el cargo en tu cuenta del proveedor?";
      if (!global.confirm(text)) {
        M.toast("Generación cancelada: no se autorizó el cargo.", "info");
        return;
      }
      payload[paid.flag] = true;
    }

    setSubmitting(true);
    try {
      const data = await M.apiV1("/api/v1/videos", { method: "POST", body: payload });
      const taskId = data && (data.task_id || data.taskId || data.id);
      if (!taskId) {
        throw new M.ApiError("El backend no devolvió el ID de la nueva tarea.", 500);
      }
      markRequestSuccess();
      M.toast("Tarea creada. Mostrando el progreso…", "info");
      const viewing = M.viewTask(taskId, { notify: true, subject: payload.video_subject });
      if (global.innerWidth <= 1080 && M.el.activeTaskCard.scrollIntoView) {
        M.el.activeTaskCard.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      await viewing;
      if (M.refreshHistory) M.refreshHistory({ reset: true, silent: true });
    } catch (err) {
      const message = reportRequestError(err);
      M.toast(message, "error");
      if (err && err.status === 400 && /confirm_.*_charge/i.test(message)) {
        M.toast("El proveedor seleccionado requiere autorizar cargos; vuelve a intentarlo y acepta la confirmación.", "warn");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGenerateScript() {
    if (M.state.submitting) return;
    if (!requireSubject()) return;
    if (!requireBaseUrl()) return;

    const btn = M.el.generateScriptBtn;
    M.setButtonBusy(btn, true, "Generando guion…");
    try {
      const payload = M.collectScriptPayload();
      const data = await M.apiV1("/api/v1/scripts", { method: "POST", body: payload });
      const script =
        data && typeof data.video_script === "string"
          ? data.video_script
          : data && typeof data.script === "string"
            ? data.script
            : "";
      if (!script.trim()) {
        throw new M.ApiError("El backend no devolvió ningún guion.", 502);
      }
      M.el.video_script.value = script;
      markRequestSuccess();
      M.toast("Guion generado y añadido al formulario.", "success");
    } catch (err) {
      M.toast(reportRequestError(err), "error");
    } finally {
      M.setButtonBusy(btn, false);
    }
  }

  async function handleGenerateTerms() {
    if (M.state.submitting) return;
    if (!requireSubject()) return;
    if (!requireBaseUrl()) return;

    const btn = M.el.generateTermsBtn;
    M.setButtonBusy(btn, true, "Generando…");
    try {
      const payload = M.collectTermsPayload();
      const data = await M.apiV1("/api/v1/terms", { method: "POST", body: payload });
      const raw = data && data.video_terms !== undefined ? data.video_terms : data && data.terms;
      let text = "";
      if (Array.isArray(raw)) {
        text = raw
          .map(function (item) {
            return String(item == null ? "" : item).trim();
          })
          .filter(Boolean)
          .join(", ");
      } else if (typeof raw === "string") {
        text = raw.trim();
      }
      if (!text) {
        throw new M.ApiError("El backend no devolvió palabras clave.", 502);
      }
      M.el.video_terms.value = text;
      markRequestSuccess();
      M.toast("Palabras clave generadas y añadidas.", "success");
    } catch (err) {
      M.toast(reportRequestError(err), "error");
    } finally {
      M.setButtonBusy(btn, false);
    }
  }

  function fillExample() {
    if (M.state.submitting) return;
    const example = {
      video_subject: "3 hábitos sencillos para mejorar tu productividad cada día",
      video_language: "es-ES",
      paragraph_number: "2",
      video_script:
        "¿Te cuesta mantener el foco a lo largo del día? La productividad no depende de trabajar más horas, sino de proteger tu atención de las distracciones.\n\nEmpieza tus mañanas planificando solo tres tareas importantes. Trabaja en bloques de veinticinco minutos sin notificaciones y termina el día revisando lo que conseguiste. Con estos tres hábitos notarás avances reales en muy poco tiempo.",
      video_terms: "productividad, escritorio, agenda, enfoque, oficina",
      voice_name: "es-ES-ElviraNeural-Female",
      video_clip_duration: "5",
      video_count: "1",
    };
    Object.keys(example).forEach(function (id) {
      const node = M.el[id];
      if (node) node.value = example[id];
    });
    const radio = document.querySelector('input[name="video_aspect"][value="9:16"]');
    if (radio) radio.checked = true;
    M.el.subtitle_enabled.checked = true;
    M.el.bgm_type.value = "random";
    syncSubtitleSettings();
    M.markSubjectError(false);
    M.el.video_subject.focus();
    M.toast("Ejemplo cargado. Puedes editarlo o pulsar «Generar vídeo con IA».", "info");
  }

  M.bindFormEvents = function () {
    const el = M.el;
    el.videoForm.addEventListener("submit", handleSubmit);
    el.generateScriptBtn.addEventListener("click", handleGenerateScript);
    el.generateTermsBtn.addEventListener("click", handleGenerateTerms);
    el.fillExampleBtn.addEventListener("click", fillExample);
    el.subtitle_enabled.addEventListener("change", syncSubtitleSettings);
    el.video_subject.addEventListener("input", function () {
      if (el.video_subject.value.trim()) M.markSubjectError(false);
    });
  };

  M.init = function () {
    M.cacheDom();
    initRangeOutputs();
    M.populateSettingsInputs();
    M.bindFormEvents();
    if (M.bindSettingsEvents) M.bindSettingsEvents();
    if (M.bindTaskEvents) M.bindTaskEvents();
    syncSubtitleSettings();
    M.resetHistory();
    M.resetTaskView();

    if (M.getBaseUrl()) {
      M.connectFlow({ notify: false });
    } else {
      M.setConnectionState("unconfigured");
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", M.init);
  } else {
    M.init();
  }
})(window);
