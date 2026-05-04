# Customer Attributes Detector

A static, browser-only web app that uses an AI model to enrich customer records (full name + nationality) with suggested first/last name, gender, cultural addressing preference (First Name vs Last Name), confidence scores, reasoning, and a review status. Results can be reviewed/edited in-place and exported back to Excel.

No backend. AI calls go directly from the browser to the configured endpoint.

## Run it

Just open `index.html` in a modern browser. For best results (some browsers restrict file APIs from `file://`), serve it locally:

```powershell
# Option A: Python
python -m http.server 8080

# Option B: Node
npx serve .
```

Then visit `http://localhost:8080`.

## Configure AI (Microsoft Foundry / Azure OpenAI)

Click the cog icon in the top-right and fill in:

- **Endpoint** — resource base URL only, e.g. `https://your-resource.openai.azure.com` (no `/openai/...` path)
- **API Key** — your Azure OpenAI key
- **Deployment Name** — the deployment you created in Foundry / Azure OpenAI Studio (e.g. `gpt-4o-mini`)
- **API Version** — e.g. `2024-10-21` (default)
- **Batch Size** (default 10)
- **Temperature** (default `0` for deterministic, repeatable results — change at your own risk)
- **Max Tokens** (default 400)
- **Retry Count** (default 2)

The app will call:
```
{Endpoint}/openai/deployments/{Deployment}/chat/completions?api-version={API Version}
```
with header `api-key: {API Key}`.

## Name parsing strategy

The model is given a structured cross-cultural prompt with strong defaults for Gulf telecom data, plus 6 worked examples. Highlights:

- **Compound abbreviations are always expanded.** `A.Aziz`, `Abd Aziz`, `Abdul Aziz`, `Abdel Aziz`, `Abd-al-Aziz` → `Abdulaziz`. Same for the other 99 theophoric attributes (Rahman, Karim, Latif, Hakim, Hameed, Majeed, Wahab, Qadir, Salam, Ghani, Razzaq, Sattar, Jabbar, Khaliq, Muhsin, Nasir, Rauf, Samad, Wadood, …).
- **Mohammed family.** `Mohd`, `Md`, `Md.`, `Muhd`, `Mhd`, `Mhmd`, `M.` (with a Muslim surname) → `Mohammed`. In Pakistani/Indian-Muslim/Bangladeshi names `Mohd` is treated as a religious honorific and the actual given name (the next token) becomes `suggestedFirstName`.
- **Standalone bare initials are never preserved.** `A.` with no continuation is expanded to the most likely full name for the nationality (e.g. `A.` + Qatari + male signals → `Ahmed` or `Abdullah`) with reduced first-name confidence.
- **Patronymic markers.** `bin`/`ibn` (male), `bint`/`bt.`/`bte.`/`binti` (female), `umm` (female), `abu` (male), `ben` (male), `ould` (male), `ait` (male). These are treated as structural and not placed into name fields.
- **Family-name article prefixes.** `Al`, `Al-`, `El`, `El-`, `Ash`, `Ad`, `Az`, `Ar`, `At`, `As`, `An`, `Aal` are kept attached to the surname.
- **Per-culture rules** for: Gulf Arab, Levantine, North African, Iranian, Turkish, Pakistani, Indian (incl. South-Indian initial-prefix pattern), Sikh (Singh/Kaur), Bangladeshi, Sri Lankan, Malay/Indonesian (binti/bt.), Filipino (Spanish-influenced), Vietnamese (family-name-first), Thai, Chinese, Korean, Japanese, Anglo, French/Italian/German/Dutch/Scandinavian, Hispanic/Latino (paternal+maternal), Brazilian Portuguese (reversed), Russian/Slavic patronymics, Yoruba/Igbo/Hausa/Akan, Amharic (no family name), Swahili, Southern African, Hebrew/Israeli, Greek/Armenian/Georgian.
- **Customer-service addressing default.** Most cultures default to First Name in CC contexts (Gulf, Levant, Pakistani, Indian, Filipino, Vietnamese, Western, Hispanic, etc.). Last Name is the cultural default for Chinese/Korean/Japanese formal address.
- **Consistency.** Records that differ only in abbreviation, honorific, diacritics, or transliteration MUST yield the same gender and addressing decision; only the name strings and confidence numbers may differ.
- **Determinism.** Default temperature is `0`. Same input → same output across reruns.
- **Reasoning model support.** Deployments whose name matches the o1 / o3 / o4 family (e.g. `o3-mini`, `o1-preview`) are auto-detected. The app automatically switches to `max_completion_tokens` (with a higher floor so reasoning tokens don't squeeze the answer) and omits `temperature`, which those models don't accept.
- **Bare-initial guardrail.** As a safety net, if the model still emits a bare letter in either name field, the app retries the call once with an explicit "expand it" instruction before accepting the result.

Click **Test Connection** to verify, then **Save**. Settings are stored only in this browser's local storage.

> AI credentials are stored in this browser's local storage. Use only in a trusted environment.

## Excel Input Format

Required columns:

| FullName | Nationality |
|---|---|
| Ahmed Mohammed Al Thani | Qatari |
| Maria Garcia Lopez | Spanish |
| Wei Zhang | Chinese |
| Abdul Rahman Khan | Pakistani |

If `FullName` is missing the row is marked **Invalid Input**. If `Nationality` is missing the row is still processed with reduced confidence.

## Files

- `index.html` — markup
- `styles.css` — styling
- `excel.js` — SheetJS-based import/export
- `ai.js` — Azure OpenAI / OpenAI chat completions client + JSON normalization
- `app.js` — UI logic, state, batching, rendering, editing, export

## Privacy

Customer data is held only in browser memory for the duration of the session. Nothing is persisted except the AI configuration in local storage.
