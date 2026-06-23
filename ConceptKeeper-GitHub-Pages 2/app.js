import * as pdfjsLib from "./vendor/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.mjs", import.meta.url).toString();

const app = document.getElementById("app");
const state = {
  decks: [],
  screen: "library",
  deckId: null,
  mode: "all",
  queue: [],
  index: 0,
  selectedLetter: null,
  answerResult: null,
  busy: false,
  toast: ""
};

boot();

async function boot() {
  state.decks = await loadDecks();
  render();
  registerServiceWorker();
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    return;
  }
  if (!/^https?:$/.test(location.protocol)) {
    return;
  }
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

function render() {
  if (state.screen === "deck") {
    renderDeck();
    return;
  }
  if (state.screen === "quiz") {
    renderQuiz();
    return;
  }
  renderLibrary();
}

function renderLibrary() {
  const decks = state.decks;
  app.innerHTML = "";
  const screen = div("screen");
  screen.append(topbar("Concept Keeper", null, importButton()));

  if (!decks.length) {
    const empty = div("empty");
    empty.append(
      div("empty-mark", svgBook()),
      heading("No decks yet", 2),
      button("primary", "Import exam pack", openImporter)
    );
    screen.append(empty);
  } else {
    const list = div("deck-list");
    decks.forEach((deck) => list.append(deckRow(deck)));
    screen.append(list);
  }

  app.append(screen, toastNode());
}

function renderDeck() {
  const deck = currentDeck();
  if (!deck) {
    state.screen = "library";
    renderLibrary();
    return;
  }

  app.innerHTML = "";
  const screen = div("screen");
  screen.append(topbar("Study", backButton(() => navigate("library")), deleteButton(deck)));

  const titlePanel = div("status-panel");
  titlePanel.innerHTML = `
    <strong>${escapeHtml(deck.title)}</strong>
    <div class="progress-shell"><div class="progress-bar" style="width:${masteryRatio(deck) * 100}%"></div></div>
    <span>${deck.sourceName ? escapeHtml(deck.sourceName) : "Imported deck"}</span>
  `;
  screen.append(titlePanel);

  const metrics = div("metrics");
  metrics.append(metric("Questions", deck.questions.length), metric("Mastery", `${Math.round(masteryRatio(deck) * 100)}%`));
  screen.append(metrics);

  const list = div("study-list");
  list.append(
    modeButton("all", "All", `${deck.questions.length} questions`),
    modeButton("weak", "Practice", `${practiceQuestions(deck).length || deck.questions.length} due`),
    modeButton("shuffle", "Shuffle", "Mixed order")
  );
  screen.append(list);

  app.append(screen, toastNode());
}

function renderQuiz() {
  const deck = currentDeck();
  if (!deck) {
    navigate("library");
    return;
  }
  if (!state.queue.length) {
    buildQueue(deck, state.mode);
  }

  const question = questionAtCurrentIndex(deck);
  if (!question) {
    renderComplete(deck);
    return;
  }

  app.innerHTML = "";
  const screen = div("screen");
  screen.append(topbar(modeLabel(state.mode), backButton(() => navigateToDeck(deck.id)), null));

  const progress = div("status-panel");
  const progressValue = state.queue.length ? (state.index / state.queue.length) * 100 : 0;
  progress.innerHTML = `
    <strong>${state.index + 1}/${state.queue.length}</strong>
    <div class="progress-shell"><div class="progress-bar" style="width:${progressValue}%"></div></div>
  `;
  screen.append(progress);

  const panel = div("question-panel");
  panel.append(span("question-number", `Question ${question.number}`));
  const questionText = document.createElement("p");
  questionText.className = "question-text";
  questionText.textContent = question.prompt;
  panel.append(questionText);

  const options = div("options");
  question.options.forEach((option) => options.append(optionButton(deck, question, option)));
  panel.append(options, feedbackNode(question));
  screen.append(panel);

  const actions = div("bottom-actions");
  const next = button("primary", state.index + 1 === state.queue.length ? "Finish" : "Next", nextQuestion);
  next.disabled = !state.selectedLetter;
  actions.append(next);
  screen.append(actions);

  app.append(screen, toastNode());
}

function renderComplete(deck) {
  app.innerHTML = "";
  const screen = div("screen");
  screen.append(topbar("Complete", backButton(() => navigateToDeck(deck.id)), null));
  const panel = div("empty");
  panel.append(
    div("empty-mark", svgCheck()),
    heading("Session complete", 2),
    button("primary", `Restart ${modeLabel(state.mode)}`, () => startQuiz(deck.id, state.mode))
  );
  screen.append(panel);
  app.append(screen, toastNode());
}

function deckRow(deck) {
  const row = button("deck-row", "", () => navigateToDeck(deck.id));
  row.innerHTML = `
    <div class="deck-main">
      <h2 class="deck-name">${escapeHtml(deck.title)}</h2>
      <span class="deck-count">${deck.questions.length}</span>
    </div>
    <div class="deck-meta">
      <span>${answeredCount(deck)} answered</span>
      <span>${Math.round(masteryRatio(deck) * 100)}% mastery</span>
      <span>${Math.round(answerKeyCoverage(deck) * 100)}% key</span>
    </div>
  `;
  return row;
}

function modeButton(mode, title, detail) {
  const node = button("mode-button", "", () => startQuiz(state.deckId, mode));
  node.innerHTML = `<strong>${title}</strong><span>${detail}</span>`;
  return node;
}

function optionButton(deck, question, option) {
  const node = button(`option-button ${optionClass(question, option)}`, "", () => chooseAnswer(deck, question, option.letter));
  node.disabled = Boolean(state.selectedLetter);
  node.innerHTML = `
    <span class="option-letter">${escapeHtml(option.letter)}</span>
    <span>${escapeHtml(option.text)}</span>
  `;
  return node;
}

function feedbackNode(question) {
  if (!state.selectedLetter) {
    return document.createDocumentFragment();
  }
  const node = div("feedback");
  if (!question.correctLetter) {
    node.textContent = `Saved: ${state.selectedLetter}`;
    return node;
  }
  if (state.answerResult) {
    node.classList.add("good");
    node.textContent = "Correct";
  } else {
    node.classList.add("bad");
    node.textContent = `Correct answer: ${question.correctLetter}`;
  }
  return node;
}

function optionClass(question, option) {
  if (!state.selectedLetter) {
    return "";
  }
  if (question.correctLetter && option.letter === question.correctLetter) {
    return "correct";
  }
  if (option.letter === state.selectedLetter && question.correctLetter && option.letter !== question.correctLetter) {
    return "wrong";
  }
  if (option.letter === state.selectedLetter) {
    return "selected";
  }
  return "";
}

function topbar(title, left, right) {
  const bar = div("topbar");
  bar.append(left || span("", ""));
  const center = document.createElement("div");
  center.append(heading(title, 1));
  bar.append(center);
  bar.append(right || span("", ""));
  return bar;
}

function importButton() {
  const node = button("icon-button", svgImport(), openImporter);
  node.setAttribute("aria-label", "Import");
  return node;
}

function backButton(action) {
  const node = button("icon-button", svgBack(), action);
  node.setAttribute("aria-label", "Back");
  return node;
}

function deleteButton(deck) {
  const node = button("icon-button danger", svgTrash(), async () => {
    if (!confirm(`Delete ${deck.title}?`)) {
      return;
    }
    state.decks = state.decks.filter((item) => item.id !== deck.id);
    await saveDecks();
    navigate("library");
  });
  node.setAttribute("aria-label", "Delete deck");
  return node;
}

async function openImporter() {
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.accept = ".zip,.pdf,.txt,.md,.csv,.docx,application/zip,application/pdf,text/plain";
  input.className = "hidden";
  input.addEventListener("change", () => importFiles(Array.from(input.files || [])));
  document.body.append(input);
  input.click();
  setTimeout(() => input.remove(), 60_000);
}

async function importFiles(files) {
  if (!files.length) {
    return;
  }

  try {
    state.busy = true;
    showToast("Reading exam files...");

    const documents = [];
    for (const file of files) {
      const buffer = await file.arrayBuffer();
      documents.push(...await documentsFromData(buffer, file.name));
    }

    const importedDecks = decksFromDocuments(documents);
    if (!importedDecks.length) {
      showToast("No multiple-choice questions found.");
      return;
    }

    mergeDecks(importedDecks);
    await saveDecks();
    showToast(`Imported ${importedDecks.length} deck${importedDecks.length === 1 ? "" : "s"}.`);
    navigate("library");
  } catch (error) {
    showToast(error.message || "Import failed.");
  } finally {
    state.busy = false;
  }
}

async function documentsFromData(buffer, name) {
  const lower = name.toLowerCase();

  if (lower.endsWith(".zip")) {
    const zip = await JSZip.loadAsync(buffer);
    const docs = [];
    const entries = Object.values(zip.files).filter((entry) => !entry.dir && !entry.name.startsWith("__MACOSX/"));
    for (const entry of entries) {
      const entryBuffer = await entry.async("arraybuffer");
      docs.push(...await documentsFromData(entryBuffer, entry.name));
    }
    return docs;
  }

  if (lower.endsWith(".pdf")) {
    const text = await textFromPdf(buffer);
    return text.trim() ? [{ name, text }] : [];
  }

  if (lower.endsWith(".docx")) {
    const text = await textFromDocx(buffer);
    return text.trim() ? [{ name, text }] : [];
  }

  if (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".csv")) {
    const text = decodeText(buffer);
    return text.trim() ? [{ name, text: cleanImportedText(text) }] : [];
  }

  return [];
}

async function textFromPdf(buffer) {
  const pdf = await pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    disableFontFace: true,
    isEvalSupported: false,
    standardFontDataUrl: new URL("./vendor/standard_fonts/", import.meta.url).toString()
  }).promise;

  const pages = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(textItemsToLines(content.items));
  }
  return cleanImportedText(pages.join("\n"));
}

function textItemsToLines(items) {
  const lines = new Map();
  items.forEach((item) => {
    const text = (item.str || "").trim();
    if (!text) {
      return;
    }
    const transform = item.transform || [1, 0, 0, 1, 0, 0];
    const x = Math.round(transform[4]);
    const y = Math.round(transform[5]);
    const key = String(y);
    if (!lines.has(key)) {
      lines.set(key, []);
    }
    lines.get(key).push({ x, text });
  });

  return Array.from(lines.entries())
    .sort((left, right) => Number(right[0]) - Number(left[0]))
    .map(([, parts]) => parts.sort((left, right) => left.x - right.x).map((part) => part.text).join(" "))
    .join("\n");
}

async function textFromDocx(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const entry = zip.file("word/document.xml");
  if (!entry) {
    return "";
  }
  const xml = await entry.async("text");
  const withBreaks = xml
    .replace(/<\/w:p>/g, "\n")
    .replace(/<\/w:tr>/g, "\n")
    .replace(/<w:tab\s*\/>/g, " ");
  return cleanImportedText(decodeEntities(withBreaks.replace(/<[^>]+>/g, " ")));
}

function decksFromDocuments(documents) {
  const combinedText = documents.map((doc) => doc.text).join("\n\n");
  const answerKeys = parseAnswerKeys(combinedText);
  const withQuestions = documents.filter((doc) => questionCount(doc.text) > 0);
  const preferred = withQuestions.filter((doc) => {
    const name = doc.name.toLowerCase();
    return name.includes("senza") || (!name.includes("soluz") && !name.includes("answer"));
  });
  const questionDocs = preferred.length ? preferred : withQuestions;

  const decks = questionDocs.flatMap((doc) => parseDecks(doc.text, doc.name, answerKeys));
  return deduplicateDecks(decks);
}

function parseDecks(text, sourceName, answerKeys) {
  return splitIntoSections(text, sourceName).map((section) => {
    const questions = parseQuestions(section.body).map((question) => ({
      ...question,
      correctLetter: answerLetter(question.number, section.number, answerKeys)
    }));
    return {
      id: randomId(),
      title: section.title,
      sourceName,
      importedAt: new Date().toISOString(),
      questions
    };
  }).filter((deck) => deck.questions.length);
}

function parseQuestions(text) {
  const questions = [];
  let current = null;

  const finish = () => {
    if (current && current.options.length >= 2 && current.promptLines.join(" ").trim()) {
      questions.push({
        id: randomId(),
        number: current.number,
        prompt: cleanWhitespace(current.promptLines.join(" ")),
        options: current.options,
        correctLetter: null,
        lastSelectedLetter: null,
        attempts: 0,
        correctAttempts: 0,
        correctStreak: 0
      });
    }
    current = null;
  };

  normalizedLines(text).forEach((rawLine) => {
    const line = rawLine.trim();
    if (!line) {
      return;
    }

    const questionMatch = line.match(/^([0-9]{1,3})[\.)]\s*(.+)$/);
    if (questionMatch && questionMatch[2].length > 1) {
      finish();
      current = {
        number: Number(questionMatch[1]),
        promptLines: [questionMatch[2]],
        options: [],
        currentOptionLetter: null
      };
      return;
    }

    const optionMatch = line.match(/^([A-H])[\.)]\s*(.*)$/i);
    if (optionMatch && current) {
      const letter = optionMatch[1].toUpperCase();
      current.currentOptionLetter = letter;
      current.options.push({ letter, text: cleanWhitespace(optionMatch[2]) });
      return;
    }

    if (!current) {
      return;
    }
    const letter = current.currentOptionLetter;
    if (letter) {
      const index = current.options.findIndex((option) => option.letter === letter);
      current.options[index].text = cleanWhitespace(`${current.options[index].text} ${line}`);
    } else {
      current.promptLines.push(line);
    }
  });

  finish();
  return questions;
}

function parseAnswerKeys(text) {
  const keys = {};
  let currentSimulation = null;
  let sawSolutionCue = false;

  normalizedLines(text).forEach((rawLine) => {
    const line = rawLine.trim();
    if (!line) {
      return;
    }
    const lower = line.toLowerCase();
    if (lower.includes("soluz") || lower.includes("rispost") || lower.includes("answer")) {
      sawSolutionCue = true;
      currentSimulation = null;
    }

    const simulationMatch = line.match(/^(?:simulazione|prova|test)\s+([0-9]+)\b/i);
    if (simulationMatch) {
      currentSimulation = Number(simulationMatch[1]);
      return;
    }

    const answerMatch = line.match(/^([0-9]{1,3})[\.)]\s*([A-H])\s*$/i);
    if (!answerMatch || (!sawSolutionCue && currentSimulation === null)) {
      return;
    }

    const simulationNumber = currentSimulation || 1;
    keys[simulationNumber] ||= {};
    keys[simulationNumber][Number(answerMatch[1])] = answerMatch[2].toUpperCase();
  });

  mergePackedAnswerKeys(keys, text);
  return keys;
}

function mergePackedAnswerKeys(keys, text) {
  const solutionStart = text.search(/soluz|rispost|answer/i);
  if (solutionStart < 0) {
    return;
  }

  const solutionText = text.slice(solutionStart);
  const simulationMatches = Array.from(solutionText.matchAll(/(?:simulazione|prova|test)\s+([0-9]+)\b/gi));
  if (!simulationMatches.length) {
    return;
  }

  simulationMatches.forEach((match, index) => {
    const simulationNumber = Number(match[1]);
    const start = match.index + match[0].length;
    const end = index + 1 < simulationMatches.length ? simulationMatches[index + 1].index : solutionText.length;
    const section = solutionText.slice(start, end);
    keys[simulationNumber] ||= {};

    for (const answerMatch of section.matchAll(/\b([0-9]{1,3})[\.)]\s*([A-H])\b/gi)) {
      keys[simulationNumber][Number(answerMatch[1])] = answerMatch[2].toUpperCase();
    }
  });
}

function answerLetter(questionNumber, simulationNumber, answerKeys) {
  if (simulationNumber && answerKeys[simulationNumber]?.[questionNumber]) {
    return answerKeys[simulationNumber][questionNumber];
  }
  const simulations = Object.keys(answerKeys);
  if (simulations.length === 1) {
    return answerKeys[simulations[0]][questionNumber] || null;
  }
  return null;
}

function splitIntoSections(text, sourceName) {
  const matches = Array.from(text.matchAll(/^\s*(Simulazione|Prova|Test)\s+([0-9]+)\b[^\n]*/gim));
  if (!matches.length) {
    return [{ title: cleanTitle(sourceName), number: null, body: text }];
  }

  return matches.map((match, index) => {
    const start = match.index;
    const end = index + 1 < matches.length ? matches[index + 1].index : text.length;
    return {
      title: cleanWhitespace(match[0]),
      number: Number(match[2]),
      body: text.slice(start, end)
    };
  });
}

function questionCount(text) {
  return parseQuestions(text).length;
}

function deduplicateDecks(decks) {
  const best = new Map();
  decks.forEach((deck) => {
    const signature = deck.questions.slice(0, 8).map((question) => question.prompt.toLowerCase().replace(/\s+/g, "")).join("|");
    const existing = best.get(signature);
    if (!existing || answerKeyCoverage(deck) > answerKeyCoverage(existing)) {
      best.set(signature, deck);
    }
  });
  return Array.from(best.values()).sort((left, right) => firstNumber(left.title) - firstNumber(right.title));
}

function mergeDecks(newDecks) {
  const merged = [...state.decks];
  newDecks.forEach((deck) => {
    const signature = deckSignature(deck);
    const index = merged.findIndex((item) => deckSignature(item) === signature);
    if (index >= 0) {
      if (answerKeyCoverage(deck) > answerKeyCoverage(merged[index])) {
        deck.id = merged[index].id;
        merged[index] = deck;
      }
    } else {
      merged.push(deck);
    }
  });
  state.decks = merged.sort((left, right) => new Date(right.importedAt) - new Date(left.importedAt));
}

function startQuiz(deckId, mode) {
  const deck = state.decks.find((item) => item.id === deckId);
  if (!deck) {
    return;
  }
  state.deckId = deckId;
  state.mode = mode;
  buildQueue(deck, mode);
  state.screen = "quiz";
  render();
}

function buildQueue(deck, mode) {
  let questions = deck.questions;
  if (mode === "weak") {
    questions = practiceQuestions(deck);
    if (!questions.length) {
      questions = deck.questions;
    }
  }
  if (mode === "shuffle") {
    questions = [...deck.questions].sort(() => Math.random() - 0.5);
  }
  state.queue = questions.map((question) => question.id);
  state.index = 0;
  state.selectedLetter = null;
  state.answerResult = null;
}

function chooseAnswer(deck, question, letter) {
  if (state.selectedLetter) {
    return;
  }
  const normalized = letter.toUpperCase();
  const deckIndex = state.decks.findIndex((item) => item.id === deck.id);
  const questionIndex = state.decks[deckIndex].questions.findIndex((item) => item.id === question.id);
  const target = state.decks[deckIndex].questions[questionIndex];
  const result = target.correctLetter ? target.correctLetter === normalized : null;

  target.lastSelectedLetter = normalized;
  target.attempts += 1;
  if (result === true) {
    target.correctAttempts += 1;
    target.correctStreak += 1;
  } else if (result === false) {
    target.correctStreak = 0;
  }

  state.selectedLetter = normalized;
  state.answerResult = result;
  saveDecks();
  render();
}

function nextQuestion() {
  state.selectedLetter = null;
  state.answerResult = null;
  state.index += 1;
  render();
}

function navigate(screen) {
  state.screen = screen;
  state.selectedLetter = null;
  state.answerResult = null;
  render();
}

function navigateToDeck(deckId) {
  state.deckId = deckId;
  state.screen = "deck";
  state.selectedLetter = null;
  state.answerResult = null;
  render();
}

function currentDeck() {
  return state.decks.find((deck) => deck.id === state.deckId);
}

function questionAtCurrentIndex(deck) {
  const id = state.queue[state.index];
  return deck.questions.find((question) => question.id === id);
}

function practiceQuestions(deck) {
  return deck.questions.filter((question) => question.correctStreak === 0 || question.lastSelectedLetter !== question.correctLetter);
}

function answeredCount(deck) {
  return deck.questions.filter((question) => question.lastSelectedLetter).length;
}

function masteryRatio(deck) {
  if (!deck.questions.length) {
    return 0;
  }
  return deck.questions.filter((question) => question.correctStreak >= 2).length / deck.questions.length;
}

function answerKeyCoverage(deck) {
  if (!deck.questions.length) {
    return 0;
  }
  return deck.questions.filter((question) => question.correctLetter).length / deck.questions.length;
}

function deckSignature(deck) {
  const questionPart = deck.questions.slice(0, 8).map((question) => question.prompt.toLowerCase().replace(/\s+/g, "")).join("|");
  return `${deck.questions.length}|${questionPart}`;
}

function modeLabel(mode) {
  if (mode === "weak") {
    return "Practice";
  }
  if (mode === "shuffle") {
    return "Shuffle";
  }
  return "All";
}

function metric(title, value) {
  const node = div("metric");
  node.innerHTML = `<strong>${escapeHtml(String(value))}</strong><span>${escapeHtml(title)}</span>`;
  return node;
}

function showToast(message) {
  state.toast = message;
  render();
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => {
    state.toast = "";
    render();
  }, 2400);
}

function toastNode() {
  const node = div(`toast ${state.toast ? "" : "hidden"}`);
  node.textContent = state.toast;
  return node;
}

function div(className, content) {
  const node = document.createElement("div");
  node.className = className;
  if (content !== undefined) {
    if (typeof content === "string") {
      node.innerHTML = content;
    } else {
      node.append(content);
    }
  }
  return node;
}

function span(className, text) {
  const node = document.createElement("span");
  node.className = className;
  node.textContent = text;
  return node;
}

function heading(text, level) {
  const node = document.createElement(`h${level}`);
  node.className = level === 1 ? "title" : "";
  node.textContent = text;
  return node;
}

function button(className, content, action) {
  const node = document.createElement("button");
  node.className = className;
  if (content instanceof Node) {
    node.append(content);
  } else {
    node.innerHTML = content;
  }
  if (action) {
    node.addEventListener("click", action);
  }
  return node;
}

function svgImport() {
  return svg(`<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>`);
}

function svgBack() {
  return svg(`<path d="m15 18-6-6 6-6"/>`);
}

function svgTrash() {
  return svg(`<path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="m6 7 1 14h10l1-14"/><path d="M9 7V4h6v3"/>`);
}

function svgBook() {
  return svg(`<path d="M5 5.5A3.5 3.5 0 0 1 8.5 2H20v17H8.5A3.5 3.5 0 0 0 5 22V5.5Z"/><path d="M5 5.5A3.5 3.5 0 0 0 1.5 2H0v17h1.5A3.5 3.5 0 0 1 5 22"/>`, 22, 24);
}

function svgCheck() {
  return svg(`<path d="M20 6 9 17l-5-5"/>`);
}

function svg(paths, width = 24, height = 24) {
  const wrapper = document.createElement("span");
  wrapper.innerHTML = `<svg aria-hidden="true" width="${width}" height="${height}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
  return wrapper.firstElementChild;
}

function cleanTitle(sourceName) {
  return cleanWhitespace(sourceName.replace(/\.[^.]+$/, "").replace(/[_-]/g, " ")) || "Imported quiz";
}

function firstNumber(text) {
  const match = text.match(/[0-9]+/);
  return match ? Number(match[0]) : Number.MAX_SAFE_INTEGER;
}

function randomId() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizedLines(text) {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
}

function cleanWhitespace(text) {
  return text.split(/\s+/).filter(Boolean).join(" ").trim();
}

function cleanImportedText(text) {
  return normalizedLines(text)
    .map((line) => cleanWhitespace(line))
    .join("\n")
    .trim();
}

function decodeText(buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("iso-8859-1").decode(buffer);
  }
}

function decodeEntities(text) {
  const textarea = document.createElement("textarea");
  textarea.innerHTML = text;
  return textarea.value;
}

function escapeHtml(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("concept-keeper", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("kv");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getValue(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction("kv", "readonly").objectStore("kv").get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function setValue(key, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction("kv", "readwrite").objectStore("kv").put(value, key);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function loadDecks() {
  return (await getValue("decks")) || [];
}

async function saveDecks() {
  await setValue("decks", state.decks);
}
