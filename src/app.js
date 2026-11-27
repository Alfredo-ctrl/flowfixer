const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const storageKey = "flowfixer:cases";
const els = typeof document !== "undefined" ? {
  form: $("#debugForm"),
  error: $("#errorInput"),
  stack: $("#stackInput"),
  context: $("#contextInput"),
  signalCount: $("#signalOutput"),
  summary: $("#summaryCard"),
  signals: $("#signalList"),
  steps: $("#debugSteps"),
  commands: $("#commandList"),
  helpPrompt: $("#helpPrompt"),
  cases: $("#caseList"),
  toast: $("#toast"),
  demo: $("#demoButton"),
  clear: $("#clearButton"),
  copy: $("#copyButton"),
  save: $("#saveButton"),
  export: $("#exportButton"),
  clearCases: $("#clearCasesButton")
} : {};

// si se abre el html directo sin servidor, el fetch de patterns.json falla y quedan estos dos para no dejar la app muerta
const FALLBACK_PATTERNS = [
  {
    key: "undefined-property",
    tests: ["cannot read (properties|property) of undefined", "undefined is not an object"],
    stack: "javascript",
    title: "Valor undefined usado como objeto",
    cause: "La app intenta leer una propiedad antes de que el dato exista.",
    fix: "Valida el dato antes de usarlo, revisa respuestas async y agrega estados vacios.",
    commands: ["console.table(data)"]
  },
  {
    key: "syntax",
    tests: ["syntaxerror", "unexpected token", "unexpected end"],
    stack: "javascript",
    title: "Error de sintaxis",
    cause: "Hay un caracter, llave, parentesis, coma o string sin cerrar.",
    fix: "Formatea el archivo, mira la linea exacta y revisa el bloque anterior al error.",
    commands: ["node --check <archivo>"]
  }
];

// solo comandos que sirvan para ese stack concreto, nada de relleno
const stackCommands = {
  javascript: ["node --check <archivo>"],
  react: ["npm run build"],
  python: ["python -m py_compile <archivo.py>", "python <archivo.py>"],
  git: ["git status", "git diff"],
  android: ["gradlew clean", "gradlew assembleDebug"],
  web: [],
  auto: []
};

let currentMode = "quick";
let currentReport = "";
let lastAnalysis;
let patterns = [];

// la tabla vive en patterns.json para poder añadir errores sin tocar el js
function compilePatterns(raw) {
  const list = Array.isArray(raw) ? raw : raw.patterns || [];
  return list.map((pattern) => ({
    ...pattern,
    tests: (pattern.tests || []).map((test) => test instanceof RegExp ? test : new RegExp(test, "i"))
  }));
}

async function loadPatterns() {
  try {
    const res = await fetch("src/patterns.json");
    if (!res.ok) throw new Error("no patterns");
    patterns = compilePatterns(await res.json());
  } catch {
    patterns = compilePatterns(FALLBACK_PATTERNS);
  }
  return patterns;
}

const patternsReady = typeof fetch !== "undefined" ? loadPatterns() : Promise.resolve(patterns = compilePatterns(FALLBACK_PATTERNS));

function detectStack(text, selected) {
  if (selected !== "auto") return selected;
  const lower = text.toLowerCase();

  if (/modulenotfounderror|traceback|indentationerror|python/.test(lower)) return "python";
  if (/react|vite|jsx|tsx|hydration/.test(lower)) return "react";
  if (/git|merge conflict|unmerged/.test(lower)) return "git";
  if (/gradle|android|manifest|sdk/.test(lower)) return "android";
  if (/css|cors|html|domexception/.test(lower)) return "web";
  if (/typeerror|syntaxerror|npm err|node|cannot find module|undefined/.test(lower)) return "javascript";

  return "auto";
}

// compara el error con la tabla y devuelve los patrones que coinciden, sin inventar un porcentaje de confianza
function findSignals(text, table = patterns) {
  return (table || []).filter((pattern) => pattern.tests.some((test) => {
    const re = test instanceof RegExp ? test : new RegExp(test, "i");
    return re.test(text);
  }));
}

function getFirstLine(text) {
  return text.split(/\r?\n/).map((line) => line.trim()).find(Boolean) || "Error sin titulo";
}

function signalText(signals) {
  if (!signals.length) return "sin coincidencias exactas";
  const names = signals.map((signal) => signal.title).join(", ");
  return signals.length === 1 ? `1 señal encontrada: ${names}` : `${signals.length} señales encontradas: ${names}`;
}

async function analyze() {
  await patternsReady;
  const raw = els.error.value.trim();
  const context = els.context.value.trim();
  const stack = detectStack(raw, els.stack.value);
  const signals = findSignals(raw);
  const primary = signals[0] || {
    title: stack === "auto" ? "Error no clasificado todavia" : `Error probable de ${stack}`,
    cause: "No hay una firma exacta, pero se puede depurar leyendo la primera linea y aislando el cambio reciente.",
    fix: "Busca la linea origen, reproduce el error en el caso minimo y verifica el ultimo cambio antes del fallo.",
    commands: stackCommands[stack] || stackCommands.auto
  };

  const steps = buildSteps({ raw, context, stack, signals, primary });
  const commands = [...new Set([...(primary.commands || []), ...(stackCommands[stack] || stackCommands.auto)])].slice(0, currentMode === "deep" ? 7 : 4);
  const prompt = buildHelpPrompt({ raw, context, stack, primary, steps, commands });
  currentReport = buildReport({ raw, context, stack, primary, signals, steps, commands, prompt });

  lastAnalysis = { raw, context, stack, primary, signals, signalText: signalText(signals), steps, commands, prompt, date: new Date().toLocaleString() };
  renderAnalysis(lastAnalysis);
}

function buildSteps({ raw, context, stack, signals, primary }) {
  const first = getFirstLine(raw);
  const base = [
    `Lee la primera pista: "${first.slice(0, 110)}". Normalmente ahi esta el tipo real del error.`,
    `Confirma el contexto: ${context || "anota que estabas intentando hacer justo antes del fallo"}.`,
    `Aisla el archivo o modulo que aparece mas arriba en el stack trace.`,
    primary.fix
  ];

  if (currentMode === "quick") {
    return [
      ...base,
      "Cambia una sola cosa, vuelve a correr y compara si el mensaje cambio.",
      "Cuando funcione, escribe en una linea que lo causo para no repetirlo."
    ];
  }

  return [
    ...base,
    `Clasificacion detectada: ${stack}. Si esta mal, cambia el stack manualmente y vuelve a analizar.`,
    signals.length > 1 ? "Hay multiples senales; arregla primero la que aparece mas temprano en la ejecucion." : "Si no hay mas senales, crea un caso minimo que reproduzca solo este error.",
    "Agrega una prueba o verificacion manual que falle antes y pase despues.",
    "Revisa efectos secundarios: imports, rutas, variables de entorno, version de runtime y datos vacios.",
    "Documenta solucion, comando de verificacion y archivo tocado."
  ];
}

// esto es lo que la app si hace bien: armar el prompt para pedir ayuda con todo el contexto ya puesto
function buildHelpPrompt({ raw, context, stack, primary, steps, commands }) {
  return [
    "Actua como un debugger senior y ayudame a resolver este error.",
    "",
    `Stack probable: ${stack}`,
    `Que intentaba hacer: ${context || "No especificado"}`,
    `Diagnostico inicial: ${primary.title}`,
    `Causa probable: ${primary.cause}`,
    "",
    "Error completo:",
    "```text",
    raw || "Pega aqui el error completo.",
    "```",
    "",
    "Quiero que respondas con:",
    "1. Causa mas probable.",
    "2. Pasos de debug ordenados.",
    "3. Comandos o checks concretos.",
    "4. Cambio minimo recomendado.",
    "5. Como verificar que quedo arreglado.",
    "",
    "Mi ruta actual:",
    ...steps.map((step, index) => `${index + 1}. ${step}`),
    "",
    "Comandos considerados:",
    ...commands.map((command) => `- ${command}`)
  ].join("\n");
}

function buildReport({ raw, context, stack, primary, signals, steps, commands, prompt }) {
  return [
    "# FlowFixer Debug Report",
    "",
    `Signals: ${signals.length ? signals.map((signal) => signal.title).join(", ") : "none - no exact match in the table"}`,
    `Stack: ${stack}`,
    `Context: ${context || "Not provided"}`,
    "",
    "## Summary",
    primary.title,
    "",
    "## Likely Cause",
    primary.cause,
    "",
    "## Suggested Fix",
    primary.fix,
    "",
    "## Signals",
    ...(signals.length ? signals.map((signal) => `- ${signal.title}: ${signal.cause}`) : ["- No exact signature found. Use the route to isolate the issue."]),
    "",
    "## Debug Path",
    ...steps.map((step, index) => `${index + 1}. ${step}`),
    "",
    "## Commands",
    ...commands.map((command) => `- \`${command}\``),
    "",
    "## Original Error",
    "```text",
    raw || "No error pasted.",
    "```",
    "",
    "## Help Prompt",
    "```text",
    prompt,
    "```"
  ].join("\n");
}

function renderAnalysis(analysis) {
  els.signalCount.textContent = analysis.signalText;
  els.summary.innerHTML = `
    <h3>${escapeHtml(analysis.primary.title)}</h3>
    <p>${escapeHtml(analysis.primary.cause)} ${escapeHtml(analysis.primary.fix)}</p>
  `;

  const signals = analysis.signals.length ? analysis.signals : [analysis.primary];
  els.signals.innerHTML = signals.map((signal) => `
    <div class="signal">
      <strong>${escapeHtml(signal.title)}</strong>
      <span>${escapeHtml(signal.cause)}</span>
    </div>
  `).join("");

  els.steps.innerHTML = analysis.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("");
  els.commands.innerHTML = analysis.commands.map((command) => `
    <div class="command-chip">
      <code>${escapeHtml(command)}</code>
      <button type="button" data-copy-command="${escapeHtml(command)}">copy</button>
    </div>
  `).join("");
  els.helpPrompt.textContent = analysis.prompt;
}

function fillDemo() {
  els.error.value = [
    "TypeError: Cannot read properties of undefined (reading 'map')",
    "    at ProjectList (src/components/ProjectList.jsx:18:21)",
    "    at renderWithHooks (react-dom.development.js:16305:18)",
    "    at updateFunctionComponent (react-dom.development.js:19588:20)",
    "",
    "The error appears after loading projects from localStorage."
  ].join("\n");
  els.stack.value = "react";
  els.context.value = "Estoy renderizando una lista de proyectos guardados y a veces no existe el arreglo.";
  analyze();
}

function copyText(text, message = "Copiado") {
  navigator.clipboard.writeText(text).then(() => {
    showToast(message);
  });
}

function saveCase() {
  if (!lastAnalysis) {
    showToast("Analiza primero");
    return;
  }

  const cases = getCases();
  const title = lastAnalysis.primary.title;
  cases.unshift({
    title,
    stack: lastAnalysis.stack,
    signals: lastAnalysis.signals.length,
    report: currentReport,
    analysis: lastAnalysis,
    date: new Date().toLocaleString()
  });
  setCases(cases.slice(0, 8));
  renderCases();
  showToast("Caso guardado");
}

function exportReport() {
  if (!currentReport) {
    showToast("Analiza primero");
    return;
  }

  const blob = new Blob([currentReport], { type: "text/markdown" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `flowfixer-report-${Date.now()}.md`;
  link.click();
  URL.revokeObjectURL(url);
  showToast("Reporte exportado");
}

function getCases() {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) || [];
  } catch {
    return [];
  }
}

function setCases(cases) {
  localStorage.setItem(storageKey, JSON.stringify(cases));
}

function renderCases() {
  const cases = getCases();

  if (cases.length === 0) {
    els.cases.innerHTML = `<p class="case-meta">No hay casos guardados todavia.</p>`;
    return;
  }

  els.cases.innerHTML = cases.map((item, index) => `
    <div class="case-item">
      <div>
        <p class="case-title">${escapeHtml(item.title)}</p>
        <p class="case-meta">${escapeHtml(item.stack)}${item.signals != null ? ` - ${item.signals} señal(es)` : ""} - ${escapeHtml(item.date)}</p>
      </div>
      <button type="button" data-open-case="${index}">abrir</button>
    </div>
  `).join("");
}

function loadCase(index) {
  const item = getCases()[index];
  if (!item) return;

  lastAnalysis = item.analysis;
  currentReport = item.report;
  els.error.value = item.analysis.raw;
  els.context.value = item.analysis.context || "";
  els.stack.value = item.analysis.stack === "system" ? "auto" : item.analysis.stack;
  renderAnalysis(item.analysis);
  showToast("Caso abierto");
}

function clearAll() {
  els.form.reset();
  els.signalCount.textContent = "—";
  els.summary.innerHTML = "<p>Pega un error y FlowFixer te arma el mapa de debug.</p>";
  els.signals.innerHTML = "";
  els.steps.innerHTML = "";
  els.commands.innerHTML = "";
  els.helpPrompt.textContent = "Aqui aparecera un prompt limpio para pedir ayuda a una IA o a un teammate.";
  currentReport = "";
  lastAnalysis = undefined;
  showToast("Limpio");
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add("show");
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => els.toast.classList.remove("show"), 1400);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#039;"
  })[char]);
}

function initReveal() {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) entry.target.classList.add("visible");
    });
  }, { threshold: 0.12 });

  $$(".reveal").forEach((node) => observer.observe(node));
}

if (typeof document !== "undefined") {
  els.form.addEventListener("submit", (event) => {
    event.preventDefault();
    analyze();
  });

  $$(".mode").forEach((button) => {
    button.addEventListener("click", () => {
      currentMode = button.dataset.mode;
      $$(".mode").forEach((mode) => mode.classList.toggle("active", mode === button));
      if (els.error.value.trim()) analyze();
    });
  });

  els.demo.addEventListener("click", fillDemo);
  els.clear.addEventListener("click", clearAll);
  els.copy.addEventListener("click", () => currentReport ? copyText(currentReport, "Reporte copiado") : showToast("Analiza primero"));
  els.save.addEventListener("click", saveCase);
  els.export.addEventListener("click", exportReport);
  els.clearCases.addEventListener("click", () => {
    setCases([]);
    renderCases();
    showToast("Historial limpio");
  });
  els.commands.addEventListener("click", (event) => {
    const button = event.target.closest("[data-copy-command]");
    if (button) copyText(button.dataset.copyCommand, "Comando copiado");
  });
  els.cases.addEventListener("click", (event) => {
    const button = event.target.closest("[data-open-case]");
    if (button) loadCase(Number(button.dataset.openCase));
  });

  initReveal();
  renderCases();
}

if (typeof module !== "undefined" && module.exports) module.exports = { findSignals, compilePatterns, loadPatterns, signalText };
