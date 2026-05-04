/* Main app logic */
(() => {
  const STORAGE_KEY = "cad.aiSettings.v1";
  const DEFAULT_CONFIG = {
    endpoint: "",
    apiKey: "",
    deployment: "",
    apiVersion: "2024-10-21",
    batchSize: 10,
    temperature: 0,
    maxTokens: 400,
    retryCount: 2,
  };

  const state = {
    inputRows: [],   // [{ FullName, Nationality }]
    results: [],     // enriched rows
    processing: false,
    abort: null,
  };

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const fileInput = $("fileInput");
  const fileLabel = $("fileLabel");
  const analyzeBtn = $("analyzeBtn");
  const uploadStatus = $("uploadStatus");
  const progressCard = $("progressCard");
  const progressFill = $("progressFill");
  const progressText = $("progressText");
  const resultsCard = $("resultsCard");
  const resultsBody = $("resultsBody");
  const searchInput = $("searchInput");
  const exportBtn = $("exportBtn");
  const exportStatus = $("exportStatus");

  // Settings DOM
  const settingsBackdrop = $("settingsBackdrop");
  const openSettingsBtn = $("openSettingsBtn");
  const closeSettingsBtn = $("closeSettingsBtn");
  const saveSettingsBtn = $("saveSettingsBtn");
  const resetSettingsBtn = $("resetSettingsBtn");
  const testConnectionBtn = $("testConnectionBtn");
  const toggleKeyBtn = $("toggleKeyBtn");
  const settingsStatus = $("settingsStatus");

  const cfgFields = {
    endpoint: $("cfgEndpoint"),
    apiKey: $("cfgApiKey"),
    deployment: $("cfgDeployment"),
    apiVersion: $("cfgApiVersion"),
    batchSize: $("cfgBatchSize"),
    temperature: $("cfgTemperature"),
    maxTokens: $("cfgMaxTokens"),
    retryCount: $("cfgRetryCount"),
  };

  // ---------- Settings ----------
  function loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_CONFIG };
      return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  }
  function saveConfig(cfg) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  }
  function clearConfig() {
    localStorage.removeItem(STORAGE_KEY);
  }
  function configFromForm() {
    return {
      endpoint: cfgFields.endpoint.value.trim(),
      apiKey: cfgFields.apiKey.value,
      deployment: cfgFields.deployment.value.trim(),
      apiVersion: cfgFields.apiVersion.value.trim(),
      batchSize: Math.max(1, parseInt(cfgFields.batchSize.value, 10) || 10),
      temperature: Number(cfgFields.temperature.value) || 0,
      maxTokens: Math.max(50, parseInt(cfgFields.maxTokens.value, 10) || 400),
      retryCount: Math.max(0, parseInt(cfgFields.retryCount.value, 10) || 0),
    };
  }
  function configToForm(cfg) {
    cfgFields.endpoint.value = cfg.endpoint || "";
    cfgFields.apiKey.value = cfg.apiKey || "";
    cfgFields.deployment.value = cfg.deployment || "";
    cfgFields.apiVersion.value = cfg.apiVersion || "";
    cfgFields.batchSize.value = cfg.batchSize ?? 10;
    cfgFields.temperature.value = cfg.temperature ?? 0.2;
    cfgFields.maxTokens.value = cfg.maxTokens ?? 400;
    cfgFields.retryCount.value = cfg.retryCount ?? 2;
  }

  function openSettings() {
    configToForm(loadConfig());
    setStatus(settingsStatus, "", "");
    settingsBackdrop.hidden = false;
  }
  function closeSettings() {
    settingsBackdrop.hidden = true;
  }

  openSettingsBtn.addEventListener("click", openSettings);
  closeSettingsBtn.addEventListener("click", closeSettings);
  settingsBackdrop.addEventListener("click", (e) => {
    if (e.target === settingsBackdrop) closeSettings();
  });

  toggleKeyBtn.addEventListener("click", () => {
    const isPwd = cfgFields.apiKey.type === "password";
    cfgFields.apiKey.type = isPwd ? "text" : "password";
    toggleKeyBtn.textContent = isPwd ? "Hide" : "Show";
  });

  saveSettingsBtn.addEventListener("click", () => {
    const cfg = configFromForm();
    const errors = AIClient.validateConfig(cfg);
    if (errors.length) {
      setStatus(settingsStatus, errors.join(" "), "error");
      return;
    }
    saveConfig(cfg);
    setStatus(settingsStatus, "Settings saved.", "success");
  });

  resetSettingsBtn.addEventListener("click", () => {
    if (!confirm("Clear all saved AI settings from this browser?")) return;
    clearConfig();
    configToForm({ ...DEFAULT_CONFIG });
    setStatus(settingsStatus, "Saved settings cleared.", "info");
  });

  testConnectionBtn.addEventListener("click", async () => {
    const cfg = configFromForm();
    const errors = AIClient.validateConfig(cfg);
    if (errors.length) {
      setStatus(settingsStatus, errors.join(" "), "error");
      return;
    }
    setStatus(settingsStatus, "Testing connection…", "info");
    testConnectionBtn.disabled = true;
    try {
      await AIClient.testConnection(cfg);
      setStatus(settingsStatus, "Connection successful.", "success");
    } catch (e) {
      setStatus(settingsStatus, "Connection failed: " + (e.message || e), "error");
    } finally {
      testConnectionBtn.disabled = false;
    }
  });

  // ---------- Upload ----------
  fileInput.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    fileLabel.textContent = file.name;
    setStatus(uploadStatus, "Reading file…", "info");
    try {
      const rows = await ExcelIO.readFile(file);
      state.inputRows = rows;
      analyzeBtn.disabled = false;
      setStatus(
        uploadStatus,
        `Loaded ${rows.length} row${rows.length === 1 ? "" : "s"}. Ready to analyze.`,
        "success"
      );
    } catch (err) {
      state.inputRows = [];
      analyzeBtn.disabled = true;
      setStatus(uploadStatus, err.message || String(err), "error");
    }
  });

  // ---------- Analyze ----------
  analyzeBtn.addEventListener("click", async () => {
    if (state.processing) return;
    const cfg = loadConfig();
    const errors = AIClient.validateConfig(cfg);
    if (errors.length) {
      setStatus(
        uploadStatus,
        "AI settings are incomplete. Open the settings (cog icon) to configure: " +
          errors.join(" "),
        "error"
      );
      return;
    }

    state.processing = true;
    state.abort = new AbortController();
    analyzeBtn.disabled = true;
    fileInput.disabled = true;
    progressCard.style.display = "";
    resultsCard.style.display = "";
    state.results = state.inputRows.map((r) => makePendingRow(r));
    renderTable();
    updateProgress(0, state.results.length);

    const batchSize = Math.max(1, Number(cfg.batchSize) || 10);
    let done = 0;
    const total = state.results.length;

    try {
      for (let i = 0; i < total; i += batchSize) {
        const slice = state.results.slice(i, i + batchSize);
        await Promise.all(
          slice.map(async (row, idx) => {
            const absIdx = i + idx;
            await processRow(state.results[absIdx], cfg, state.abort.signal);
            done++;
            updateProgress(done, total);
            renderRow(absIdx);
          })
        );
      }
      setStatus(uploadStatus, `Processing complete. ${total} row${total === 1 ? "" : "s"} processed.`, "success");
    } catch (e) {
      setStatus(uploadStatus, "Processing stopped: " + (e.message || e), "error");
    } finally {
      state.processing = false;
      analyzeBtn.disabled = false;
      fileInput.disabled = false;
    }
  });

  function makePendingRow(input) {
    return {
      FullName: input.FullName || "",
      Nationality: input.Nationality || "",
      suggestedFirstName: "",
      suggestedLastName: "",
      suggestedGender: "Male",
      firstNameConfidence: 0,
      lastNameConfidence: 0,
      genderConfidence: 0,
      typicalAddressName: "First Name",
      typicalAddressConfidence: 0,
      overallConfidence: 0,
      reasoning: "",
      reviewStatus: "Needs Review",
      edited: false,
      processedAt: "",
      _pending: true,
    };
  }

  async function processRow(row, cfg, signal) {
    if (!row.FullName || !row.FullName.trim()) {
      Object.assign(row, {
        suggestedFirstName: "",
        suggestedLastName: "",
        suggestedGender: "Male",
        firstNameConfidence: 0,
        lastNameConfidence: 0,
        genderConfidence: 0,
        typicalAddressName: "First Name",
        typicalAddressConfidence: 0,
        overallConfidence: 0,
        reasoning: "FullName is missing or empty.",
        reviewStatus: "Invalid Input",
        processedAt: nowIso(),
        _pending: false,
      });
      return;
    }
    try {
      const ai = await AIClient.analyze(cfg, row.FullName, row.Nationality, signal);
      Object.assign(row, ai, {
        processedAt: nowIso(),
        _pending: false,
      });
    } catch (e) {
      Object.assign(row, {
        suggestedFirstName: row.suggestedFirstName || "",
        suggestedLastName: row.suggestedLastName || "",
        suggestedGender: "Male",
        firstNameConfidence: 0,
        lastNameConfidence: 0,
        genderConfidence: 0,
        typicalAddressName: "First Name",
        typicalAddressConfidence: 0,
        overallConfidence: 0,
        reasoning: "AI processing failed; manual review required.",
        reviewStatus: "Needs Review",
        processedAt: nowIso(),
        _pending: false,
      });
    }
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function updateProgress(done, total) {
    const pct = total === 0 ? 0 : (done / total) * 100;
    progressFill.style.width = pct + "%";
    progressText.textContent = `Processing ${done} / ${total} rows`;
  }

  // ---------- Rendering ----------
  function statusClass(status) {
    switch (status) {
      case "High Confidence": return { row: "row-high", pill: "status-high" };
      case "Needs Review": return { row: "row-needs", pill: "status-needs" };
      case "Ambiguous": return { row: "row-amb", pill: "status-amb" };
      case "Invalid Input": return { row: "row-invalid", pill: "status-invalid" };
      default: return { row: "", pill: "" };
    }
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function rowHtml(row, idx) {
    const cls = statusClass(row.reviewStatus);
    const isInvalid = row.reviewStatus === "Invalid Input";
    const disabled = isInvalid ? "disabled" : "";
    return `
      <tr class="${cls.row}" data-idx="${idx}">
        <td>${escapeHtml(row.FullName)}</td>
        <td>${escapeHtml(row.Nationality)}</td>
        <td><input data-field="suggestedFirstName" type="text" value="${escapeHtml(row.suggestedFirstName)}" ${disabled} /></td>
        <td><input data-field="suggestedLastName" type="text" value="${escapeHtml(row.suggestedLastName)}" ${disabled} /></td>
        <td>
          <select data-field="suggestedGender" ${disabled}>
            <option value="Male"${row.suggestedGender === "Male" ? " selected" : ""}>Male</option>
            <option value="Female"${row.suggestedGender === "Female" ? " selected" : ""}>Female</option>
          </select>
        </td>
        <td class="confidence">${row.genderConfidence}</td>
        <td>
          <select data-field="typicalAddressName" ${disabled}>
            <option value="First Name"${row.typicalAddressName === "First Name" ? " selected" : ""}>First Name</option>
            <option value="Last Name"${row.typicalAddressName === "Last Name" ? " selected" : ""}>Last Name</option>
          </select>
        </td>
        <td class="confidence">${row.typicalAddressConfidence}</td>
        <td class="confidence">${row.overallConfidence}</td>
        <td class="reasoning">${escapeHtml(row.reasoning)}</td>
        <td><span class="row-status ${cls.pill}">${escapeHtml(row.reviewStatus)}</span></td>
        <td class="${row.edited ? "edited-yes" : "edited-no"}">${row.edited ? "Yes" : "No"}</td>
      </tr>
    `;
  }

  function renderTable() {
    const q = (searchInput.value || "").trim().toLowerCase();
    const html = [];
    state.results.forEach((row, idx) => {
      if (q && !rowMatches(row, q)) return;
      html.push(rowHtml(row, idx));
    });
    resultsBody.innerHTML = html.join("");
  }

  function renderRow(idx) {
    const tr = resultsBody.querySelector(`tr[data-idx="${idx}"]`);
    if (!tr) {
      // Row may not be visible because of filter; just refresh full table
      renderTable();
      return;
    }
    tr.outerHTML = rowHtml(state.results[idx], idx);
  }

  function rowMatches(row, q) {
    const fields = [
      row.FullName, row.Nationality,
      row.suggestedFirstName, row.suggestedLastName,
      row.suggestedGender, row.typicalAddressName,
      row.reasoning, row.reviewStatus,
    ];
    return fields.some((f) => String(f ?? "").toLowerCase().includes(q));
  }

  // Edit handling (event delegation)
  resultsBody.addEventListener("change", (e) => {
    const target = e.target;
    const field = target.dataset?.field;
    if (!field) return;
    const tr = target.closest("tr");
    const idx = Number(tr.dataset.idx);
    const row = state.results[idx];
    if (!row) return;
    const newVal = target.value;
    if (row[field] !== newVal) {
      row[field] = newVal;
      row.edited = true;
      renderRow(idx);
    }
  });

  searchInput.addEventListener("input", () => renderTable());

  // ---------- Export ----------
  exportBtn.addEventListener("click", () => {
    const q = (searchInput.value || "").trim().toLowerCase();
    const visible = state.results.filter((r) => !q || rowMatches(r, q));
    if (visible.length === 0) {
      setStatus(exportStatus, "No results to export.", "error");
      return;
    }
    try {
      const fileName = ExcelIO.buildExportFileName();
      ExcelIO.exportRows(visible, fileName);
      setStatus(
        exportStatus,
        `Exported ${visible.length} row${visible.length === 1 ? "" : "s"} to ${fileName}.`,
        "success"
      );
    } catch (e) {
      setStatus(exportStatus, "Export failed: " + (e.message || e), "error");
    }
  });

  // ---------- Helpers ----------
  function setStatus(el, msg, type) {
    el.textContent = msg || "";
    el.className = "status" + (type ? " " + type : "");
  }

  // Pre-load config into memory on startup (no UI side effect needed)
  loadConfig();
})();
