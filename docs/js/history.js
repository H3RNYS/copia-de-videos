(function (global) {
  "use strict";

  const M = window.MPT;
  if (!M) return;

  const SVG_NS = "http://www.w3.org/2000/svg";

  function makeIcon(id) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "icon");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(SVG_NS, "use");
    use.setAttribute("href", "#" + id);
    svg.appendChild(use);
    return svg;
  }

  M.getTaskTimestamp = function (task) {
    if (!task || typeof task !== "object") return 0;
    const keys = [
      "generation_submitted_at",
      "generation_started_at",
      "created_at",
      "generation_finished_at",
      "updated_at",
      "timestamp",
    ];
    for (const key of keys) {
      const n = Number(task[key]);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return 0;
  };

  M.formatTaskTime = function (task) {
    const raw = M.getTaskTimestamp(task);
    if (!raw) return { text: "", title: "" };
    const ms = raw < 1e12 ? raw * 1000 : raw;
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) return { text: "", title: "" };
    const diff = Date.now() - ms;
    let text;
    if (diff < 5000) text = "ahora mismo";
    else if (diff < 60000) text = "hace " + Math.floor(diff / 1000) + " s";
    else if (diff < 3600000) text = "hace " + Math.floor(diff / 60000) + " min";
    else if (diff < 86400000) text = "hace " + Math.floor(diff / 3600000) + " h";
    else if (diff < 604800000) text = "hace " + Math.floor(diff / 86400000) + " d";
    else {
      try {
        text = date.toLocaleDateString("es-ES", { day: "2-digit", month: "short" });
      } catch (_) {
        text = date.toISOString().slice(0, 10);
      }
    }
    let title = "";
    try {
      title = date.toLocaleString("es-ES");
    } catch (_) {
      title = date.toISOString();
    }
    return { text: text, title: title };
  };

  M.historyStateText = function (task, kind) {
    if (kind === "complete") return "Completado";
    if (kind === "failed") return "Error";
    if (kind === "processing") return "En proceso · " + M.getTaskProgress(task) + "%";
    return "Desconocido";
  };

  function renderHistoryItem(task) {
    const id = M.getTaskId(task);
    const kind = M.taskStateKind(task);

    const item = document.createElement("div");
    item.className =
      "history-item" + (id && id === M.state.currentTaskId ? " is-active" : "");
    item.dataset.taskId = id;

    const main = document.createElement("button");
    main.type = "button";
    main.className = "history-main";
    main.dataset.action = "view";
    main.dataset.taskId = id;
    main.title = "Ver tarea " + id;

    const subject = document.createElement("span");
    subject.className = "history-subject";
    subject.textContent = M.getTaskSubject(task);

    const meta = document.createElement("span");
    meta.className = "history-meta";

    const state = document.createElement("span");
    state.className = "history-state " + kind;
    state.textContent = M.historyStateText(task, kind);
    meta.appendChild(state);

    const idSpan = document.createElement("span");
    idSpan.className = "history-id";
    idSpan.textContent = "#" + M.shortId(id);
    meta.appendChild(idSpan);

    const time = M.formatTaskTime(task);
    if (time.text) {
      const timeSpan = document.createElement("span");
      timeSpan.textContent = time.text;
      if (time.title) timeSpan.title = time.title;
      meta.appendChild(timeSpan);
    }

    main.appendChild(subject);
    main.appendChild(meta);

    const del = document.createElement("button");
    del.type = "button";
    del.className = "icon-btn";
    del.dataset.action = "delete";
    del.dataset.taskId = id;
    del.title = "Borrar tarea";
    del.setAttribute("aria-label", "Borrar tarea " + M.shortId(id));
    del.appendChild(makeIcon("i-trash"));

    item.appendChild(main);
    item.appendChild(del);
    return item;
  }

  M.renderHistory = function () {
    const el = M.el;
    if (!el || !el.historyList) return;
    const h = M.state.history;
    const list = el.historyList;
    list.textContent = "";

    const emptyText = el.historyEmpty.querySelector(".empty-text");
    const hasTasks = h.tasks.length > 0;
    const hasMore = h.total > h.tasks.length;

    el.refreshHistoryBtn.classList.toggle("is-spinning", !!h.loading);
    el.refreshHistoryBtn.disabled = !!h.loading;
    el.refreshHistoryBtn.setAttribute("aria-busy", h.loading ? "true" : "false");

    if (!hasTasks) {
      el.historyEmpty.classList.remove("hidden");
      if (h.loading) emptyText.textContent = "Cargando historial…";
      else if (h.error) emptyText.textContent = h.error;
      else if (M.state.connection !== "online")
        emptyText.textContent = "Conecta tu backend para ver el historial de tareas.";
      else if (h.page > 0) emptyText.textContent = "No hay tareas todavía en tu backend.";
      else emptyText.textContent = "No hay tareas todavía o el backend no está conectado.";
    } else {
      el.historyEmpty.classList.add("hidden");
    }

    if (h.tasks.length) {
      for (const task of h.tasks) {
        list.appendChild(renderHistoryItem(task));
      }
    }

    if (h.error && hasTasks) {
      const alert = document.createElement("div");
      alert.className = "alert alert-error";
      alert.textContent = h.error;
      list.appendChild(alert);
    }

    const showMore = hasTasks && (hasMore || (h.loading && h.page > 0));
    el.loadMoreBtn.classList.toggle("hidden", !showMore);
    el.loadMoreBtn.disabled = !!h.loading;
    el.loadMoreBtn.textContent = h.loading ? "Cargando…" : "Cargar más";
  };

  M.markHistoryActive = function () {
    const list = M.el.historyList;
    if (!list) return;
    const items = list.querySelectorAll(".history-item");
    items.forEach(function (item) {
      item.classList.toggle("is-active", item.dataset.taskId === M.state.currentTaskId);
    });
  };

  M.resetHistory = function () {
    M.state.historyRequestSeq += 1;
    const h = M.state.history;
    h.tasks = [];
    h.total = 0;
    h.page = 0;
    h.loading = false;
    h.error = "";
    M.renderHistory();
  };

  M.refreshHistory = async function (options) {
    const opts = options || {};
    const h = M.state.history;

    if (opts.reset) {
      h.tasks = [];
      h.total = 0;
      h.page = 0;
      h.error = "";
    }

    if (M.state.connection !== "online") {
      h.loading = false;
      if (opts.reset) M.renderHistory();
      return;
    }

    const seq = ++M.state.historyRequestSeq;
    const nextPage = opts.reset ? 1 : (h.page || 0) + 1;
    h.loading = true;
    h.error = "";
    M.renderHistory();

    try {
      const data = await M.apiV1(
        "/api/v1/tasks?page=" + nextPage + "&page_size=" + h.pageSize
      );
      if (seq !== M.state.historyRequestSeq) return;

      const tasks = data && Array.isArray(data.tasks) ? data.tasks : Array.isArray(data) ? data : [];
      let total = tasks.length;
      if (data && data.total !== undefined && Number.isFinite(Number(data.total))) {
        total = Math.max(0, Number(data.total));
      }

      if (opts.reset) {
        h.tasks = tasks.slice();
      } else {
        const known = new Set(h.tasks.map(M.getTaskId));
        for (const task of tasks) {
          const id = M.getTaskId(task);
          if (!id || known.has(id)) continue;
          known.add(id);
          h.tasks.push(task);
        }
      }
      h.page = nextPage;
      h.total = total;
      h.loading = false;
    } catch (err) {
      if (seq !== M.state.historyRequestSeq) return;
      h.loading = false;
      h.error = (err && err.message) || "No se pudo cargar el historial.";
      if (err && (err.status === 401 || (err.status === 403 && /api key/i.test(h.error)))) {
        M.setConnectionState("auth_error", err.message);
      }
      if (!opts.silent) M.toast("No se pudo actualizar el historial.", "error");
    }

    M.renderHistory();
  };

  M.removeHistoryTask = function (id) {
    const h = M.state.history;
    const before = h.tasks.length;
    h.tasks = h.tasks.filter(function (task) {
      return M.getTaskId(task) !== id;
    });
    if (h.tasks.length < before) h.total = Math.max(0, h.total - 1);
    M.renderHistory();
  };

  M.deleteTask = async function (id, trigger) {
    if (!id) return;
    if (!global.confirm("¿Borrar esta tarea del backend? También se eliminarán sus vídeos.")) {
      return;
    }

    if (trigger) {
      trigger.disabled = true;
      trigger.classList.add("is-spinning");
    }

    try {
      await M.apiV1("/api/v1/tasks/" + encodeURIComponent(id), { method: "DELETE" });
      M.toast("Tarea borrada.", "success");
      const viewedId = M.storageGet(localStorage, M.KEYS.viewedTask);
      if (M.state.currentTaskId === id) M.resetTaskView();
      if (viewedId === id) M.clearStoredViewedTask();
      M.removeHistoryTask(id);
      M.refreshHistory({ reset: true, silent: true });
    } catch (err) {
      const status = err && typeof err.status === "number" ? err.status : 0;
      if (status === 404) {
        M.toast("La tarea ya no existía en el backend.", "info");
        const viewedId = M.storageGet(localStorage, M.KEYS.viewedTask);
        if (M.state.currentTaskId === id) M.resetTaskView();
        if (viewedId === id) M.clearStoredViewedTask();
        M.removeHistoryTask(id);
        M.refreshHistory({ reset: true, silent: true });
      } else if (status === 409) {
        M.toast("La tarea sigue en ejecución. Espera a que termine o falle antes de borrarla.", "warn");
      } else {
        if (status === 401 || (status === 403 && /api key/i.test((err && err.message) || ""))) {
          M.setConnectionState("auth_error", err.message);
        } else if (status === 403) {
          M.setConnectionState("offline", err.message);
        }
        M.toast((err && err.message) || "No se pudo borrar la tarea.", "error");
      }
    } finally {
      if (trigger && trigger.isConnected) {
        trigger.disabled = false;
        trigger.classList.remove("is-spinning");
      }
    }
  };

  M.copyText = async function (text) {
    const value = String(text == null ? "" : text);
    if (!value) return false;
    try {
      if (global.navigator && global.navigator.clipboard && global.isSecureContext) {
        await global.navigator.clipboard.writeText(value);
        return true;
      }
    } catch (_) {
      /* fallback below */
    }
    try {
      const area = document.createElement("textarea");
      area.value = value;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.top = "-1000px";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return !!ok;
    } catch (_) {
      return false;
    }
  };

  M.handleHistoryClick = function (event) {
    if (!event.target || typeof event.target.closest !== "function") return;
    const actionEl = event.target.closest("[data-action]");
    if (!actionEl || !M.el.historyList.contains(actionEl)) return;
    const action = actionEl.dataset.action;
    const id = actionEl.dataset.taskId;
    if (!id) return;

    if (action === "view") {
      M.viewTask(id, {});
      if (global.innerWidth <= 1080 && M.el.activeTaskCard.scrollIntoView) {
        M.el.activeTaskCard.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    } else if (action === "delete") {
      M.deleteTask(id, actionEl);
    }
  };

  M.bindTaskEvents = function () {
    const el = M.el;

    el.copyTaskIdBtn.addEventListener("click", async function () {
      const id =
        M.state.currentTaskId ||
        (M.state.currentTask && M.getTaskId(M.state.currentTask)) ||
        "";
      if (!id) {
        M.toast("No hay ninguna tarea activa.", "info");
        return;
      }
      const ok = await M.copyText(id);
      M.toast(ok ? "ID de tarea copiado." : "No se pudo copiar el ID.", ok ? "success" : "warn");
    });

    el.refreshHistoryBtn.addEventListener("click", function () {
      if (M.state.connection !== "online") {
        M.toast("Conecta tu backend para actualizar el historial.", "info");
        return;
      }
      M.refreshHistory({ reset: true });
    });

    el.loadMoreBtn.addEventListener("click", function () {
      if (M.state.history.loading) return;
      M.refreshHistory({ reset: false });
    });

    el.historyList.addEventListener("click", M.handleHistoryClick);
  };
})(window);
