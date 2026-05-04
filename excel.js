/* Excel import/export helpers using SheetJS (xlsx) */
const ExcelIO = (() => {
  const REQUIRED_COLS = ["FullName", "Nationality"];

  function normalizeKey(k) {
    return String(k || "").trim().toLowerCase().replace(/[\s_]+/g, "");
  }

  async function readFile(file) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    const firstSheet = wb.SheetNames[0];
    if (!firstSheet) throw new Error("The Excel file contains no sheets.");
    const ws = wb.Sheets[firstSheet];
    const rows = XLSX.utils.sheet_to_json(ws, { defval: "", raw: false });
    if (rows.length === 0) throw new Error("The Excel file is empty.");

    // Validate required columns (case/whitespace tolerant)
    const headerKeys = Object.keys(rows[0]).map(normalizeKey);
    const missing = REQUIRED_COLS.filter(
      (c) => !headerKeys.includes(normalizeKey(c))
    );
    if (missing.length > 0) {
      throw new Error(
        `Missing required column(s): ${missing.join(", ")}. The file must contain "FullName" and "Nationality".`
      );
    }

    // Map to canonical { FullName, Nationality }
    return rows.map((r) => {
      const out = { FullName: "", Nationality: "" };
      for (const k of Object.keys(r)) {
        const nk = normalizeKey(k);
        if (nk === "fullname") out.FullName = String(r[k] ?? "").trim();
        else if (nk === "nationality") out.Nationality = String(r[k] ?? "").trim();
      }
      return out;
    });
  }

  function exportRows(rows, fileName) {
    const exportData = rows.map((r) => ({
      "Original FullName": r.FullName,
      "Original Nationality": r.Nationality,
      "Suggested First Name": r.suggestedFirstName,
      "Suggested Last Name": r.suggestedLastName,
      "Suggested Gender": r.suggestedGender,
      "First Name Confidence": r.firstNameConfidence,
      "Last Name Confidence": r.lastNameConfidence,
      "Gender Confidence": r.genderConfidence,
      "Typical Address Name / Called Via": r.typicalAddressName,
      "Typical Address Confidence": r.typicalAddressConfidence,
      "Overall Confidence": r.overallConfidence,
      "Reasoning": r.reasoning,
      "Review Status": r.reviewStatus,
      "Edited Flag": r.edited ? "Yes" : "No",
      "Processed Timestamp": r.processedAt || "",
    }));
    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Results");
    XLSX.writeFile(wb, fileName);
  }

  function buildExportFileName(date = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    const y = date.getFullYear();
    const m = pad(date.getMonth() + 1);
    const d = pad(date.getDate());
    const hh = pad(date.getHours());
    const mm = pad(date.getMinutes());
    return `customer-name-gender-results-${y}-${m}-${d}-${hh}${mm}.xlsx`;
  }

  return { readFile, exportRows, buildExportFileName };
})();
