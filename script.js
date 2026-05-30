document.addEventListener("DOMContentLoaded", () => {
  const GENERATE_DELAY_MS = 1100;
  const TAB_TRANSITION_MS = 320;

  const button = document.getElementById("generateBtn");
  const clearInputBtn = document.getElementById("clearInputBtn");
  const resetBtn = document.getElementById("resetBtn");
  const input = document.getElementById("notesInput");
  const output = document.getElementById("output");
  const summaryContent = document.getElementById("summaryContent");
  const quizContent = document.getElementById("quizContent");
  const flashcardsContent = document.getElementById("flashcardsContent");
  const loadingOverlay = document.getElementById("loadingOverlay");
  const resultsPanel = document.getElementById("results");
  const resultsSubtitle = document.getElementById("resultsSubtitle");
  const charCount = document.getElementById("charCount");
  const headerStatus = document.getElementById("headerStatus");
  const statusDot = document.getElementById("statusDot");
  const quizBadge = document.getElementById("quizBadge");
  const flashcardsBadge = document.getElementById("flashcardsBadge");
  const tabIndicator = document.getElementById("tabIndicator");
  const menuBtn = document.getElementById("menuBtn");
  const topbar = document.getElementById("topbar");

  const navLinks = document.querySelectorAll(".topnav-link");
  const tabs = document.querySelectorAll(".tab");
  const tabPanels = document.querySelectorAll(".tab-panel");

  const emptyStates = {
    summary: summaryContent.querySelector(".empty-state")?.outerHTML || "",
    quiz: quizContent.querySelector(".empty-state")?.outerHTML || "",
    flashcards: flashcardsContent.querySelector(".empty-state")?.outerHTML || "",
  };

  let isGenerating = false;
  let hasResults = false;
  let activeTab = "summary";
  let tabTransitionTimer = null;

  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }

  function updateCharCount() {
    const len = input.value.length;
    const words = input.value.trim() ? input.value.trim().split(/\s+/).length : 0;
    charCount.textContent = `${len} characters · ${words} words`;
  }

  function setStatus(label, state = "ready") {
    headerStatus.textContent = label;
    statusDot.className = "pulse-dot";
    if (state === "loading") statusDot.classList.add("pulse-dot--loading");
    if (state === "success") statusDot.classList.add("pulse-dot--success");
  }

  function setNavEnabled(enabled) {
    navLinks.forEach((item) => {
      if (item.dataset.view === "results") {
        item.classList.toggle("topnav-link--locked", !enabled);
      }
    });
  }

  function setActiveNav(view, tab = "summary") {
    navLinks.forEach((item) => {
      const isWorkspace = view === "workspace" && item.dataset.view === "workspace";
      const isTab =
        view === "results" &&
        item.dataset.view === "results" &&
        item.dataset.tab === tab;
      item.classList.toggle("topnav-link--active", isWorkspace || isTab);
    });
  }

  function updateTabIndicator() {
    const activeTabEl = document.querySelector(".tab.tab--active");
    const tabBar = document.querySelector(".tab-bar");
    if (!activeTabEl || !tabIndicator || !tabBar) return;

    const barRect = tabBar.getBoundingClientRect();
    const tabRect = activeTabEl.getBoundingClientRect();
    tabIndicator.style.width = `${tabRect.width}px`;
    tabIndicator.style.transform = `translateX(${tabRect.left - barRect.left}px)`;
  }

  function showView(view, tab = "summary") {
    if (view === "results") {
      switchTab(tab);
      resultsPanel.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      document.getElementById("workspace")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    setActiveNav(view, tab);
    topbar?.classList.remove("topbar--menu-open");
    menuBtn?.setAttribute("aria-expanded", "false");
  }

  function switchTab(tabName, instant = false) {
    if (tabName === activeTab && !instant) return;

    const runSwitch = () => {
      tabs.forEach((tab) => {
        const isActive = tab.dataset.tab === tabName;
        tab.classList.toggle("tab--active", isActive);
        tab.setAttribute("aria-selected", isActive ? "true" : "false");
      });

      tabPanels.forEach((panel) => {
        const isActive = panel.dataset.tabPanel === tabName;
        panel.classList.remove("tab-panel--leaving");
        panel.classList.toggle("tab-panel--active", isActive);
        panel.toggleAttribute("hidden", !isActive);
        panel.setAttribute("aria-hidden", isActive ? "false" : "true");
      });

      activeTab = tabName;
      setActiveNav(hasResults ? "results" : "workspace", tabName);
      requestAnimationFrame(updateTabIndicator);
    };

    if (instant || !document.querySelector(".tab-panel--active")) {
      runSwitch();
      return;
    }

    const currentPanel = document.querySelector(".tab-panel--active");
    if (currentPanel) currentPanel.classList.add("tab-panel--leaving");

    clearTimeout(tabTransitionTimer);
    tabTransitionTimer = window.setTimeout(runSwitch, TAB_TRANSITION_MS);
  }

  function setLoading(loading) {
    isGenerating = loading;
    loadingOverlay.hidden = !loading;
    loadingOverlay.setAttribute("aria-busy", loading ? "true" : "false");
    button.disabled = loading;
    clearInputBtn.disabled = loading;
    resetBtn.disabled = loading;
    resultsPanel.classList.toggle("is-loading", loading);
    document.body.classList.toggle("is-generating", loading);

    if (loading) {
      setStatus("Generating…", "loading");
      resultsPanel.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function clearResults() {
    summaryContent.innerHTML = emptyStates.summary;
    quizContent.innerHTML = emptyStates.quiz;
    flashcardsContent.innerHTML = emptyStates.flashcards;
    hasResults = false;
    resultsPanel.classList.remove("has-results");
    resultsSubtitle.textContent = "Generate notes to unlock your materials.";
    quizBadge.hidden = true;
    flashcardsBadge.hidden = true;
    setNavEnabled(false);
    switchTab("summary", true);
  }

  const QUIZ_TYPE_LABELS = {
    definition: "Definition",
    cloze: "Fill in blank",
    analysis: "Analysis",
    explain: "Explain",
    sequence: "Sequence",
    review: "Review",
    application: "Apply",
    comprehension: "Comprehension",
    recall: "Recall",
    connection: "Connection",
    teach: "Teach back",
    synthesis: "Synthesis",
    example: "Example",
    compare: "Compare",
  };

  function renderResults(text) {
    const pack = StudyEngine.analyze(text);
    let { summary, concepts, quiz, flashcards, wordCount, sentenceCount } = pack;

    if (!summary?.overview) {
      summary = {
        overview: "Review the key points below and test yourself with the quiz and flashcards.",
        bullets: [text.trim().slice(0, 160)],
        sections: [],
      };
    }
    if (!concepts?.length) {
      concepts = [{ term: "Main topic", score: 1 }];
    }
    if (!quiz?.length) {
      quiz = [
        {
          question: "What are the most important ideas in your notes?",
          hint: "List at least three points from your material.",
          type: "review",
        },
      ];
    }
    if (!flashcards?.length) {
      flashcards = [
        {
          question: "Summarize your notes in one paragraph.",
          answer: text.trim().slice(0, 240) || "Add more detail to your notes for richer flashcards.",
        },
      ];
    }

    const conceptChips = `<div class="concept-row">${concepts
      .map((c) => `<span class="chip chip--concept">${escapeHtml(c.term)}</span>`)
      .join("")}</div>`;

    const bullets = `<ul class="summary-bullets">${(summary.bullets || [])
      .map((b) => `<li>${escapeHtml(b)}</li>`)
      .join("")}</ul>`;

    const structuredSections =
      summary.sections?.length > 0
        ? summary.sections
            .map(
              (sec) => `
          <div class="summary-block">
            <h4 class="summary-block-title">${escapeHtml(sec.title)}</h4>
            <ul class="summary-bullets summary-bullets--compact">
              ${sec.items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
            </ul>
          </div>
        `
            )
            .join("")
        : "";

    summaryContent.innerHTML = `
      <article class="result-card result-card--summary">
        <header class="result-card-head">
          <span class="result-card-icon" aria-hidden="true">◈</span>
          <div>
            <h3 class="result-card-title">Study summary</h3>
            <p class="result-card-meta">${wordCount} words · ${sentenceCount} sentences analyzed</p>
          </div>
        </header>
        <div class="result-card-body">
          <p class="summary-lead">${escapeHtml(summary.overview)}</p>
          ${conceptChips}
          ${structuredSections || bullets}
        </div>
        <footer class="result-card-foot">
          <span class="chip chip--accent">${concepts.length} key concepts</span>
          <span class="chip">Local AI engine</span>
        </footer>
      </article>
    `;

    quizContent.innerHTML = `
      <div class="cards-stack">
        ${quiz
          .map(
            (item, i) => `
          <article class="result-card result-card--quiz">
            <header class="result-card-head">
              <span class="quiz-number">Q${i + 1}</span>
              <span class="chip chip--cyan">${escapeHtml(QUIZ_TYPE_LABELS[item.type] || "Quiz")}</span>
            </header>
            <p class="quiz-question">${escapeHtml(item.question)}</p>
            <footer class="result-card-foot">
              <span class="quiz-hint">${escapeHtml(item.hint)}</span>
            </footer>
          </article>
        `
          )
          .join("")}
      </div>
    `;

    flashcardsContent.innerHTML = `
      <div class="flashcards-deck">
        ${flashcards
          .map(
            (card) => `
          <article class="study-flashcard">
            <div class="study-flashcard-inner">
              <div class="study-flashcard-face study-flashcard-face--front">
                <span class="study-flashcard-label">Question</span>
                <p class="study-flashcard-text">${escapeHtml(card.question)}</p>
              </div>
              <div class="study-flashcard-face study-flashcard-face--back">
                <span class="study-flashcard-label">Answer</span>
                <p class="study-flashcard-text">${escapeHtml(card.answer)}</p>
              </div>
            </div>
          </article>
        `
          )
          .join("")}
      </div>
      <p class="flashcards-tip">Hover or tap a card to reveal the answer.</p>
    `;

    hasResults = true;
    resultsPanel.classList.add("has-results");
    resultsSubtitle.textContent = `Found ${concepts.length} concepts · ${quiz.length} questions · ${flashcards.length} flashcards`;
    quizBadge.textContent = String(quiz.length);
    flashcardsBadge.textContent = String(flashcards.length);
    quizBadge.hidden = false;
    flashcardsBadge.hidden = false;
    setNavEnabled(true);
    switchTab("summary", true);
    setStatus("Ready", "success");
    requestAnimationFrame(updateTabIndicator);
  }

  function clearInputOnly() {
    input.value = "";
    updateCharCount();
    input.focus();
  }

  function resetAll() {
    if (isGenerating) return;
    clearInputOnly();
    output.innerHTML = "";
    clearResults();
    showView("workspace");
    setStatus("Ready", "ready");
  }

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      switchTab(tab.dataset.tab);
      showView("results", tab.dataset.tab);
    });
  });

  flashcardsContent.addEventListener("click", (e) => {
    const card = e.target.closest(".study-flashcard");
    if (card) card.classList.toggle("is-flipped");
  });

  navLinks.forEach((item) => {
    item.addEventListener("click", () => {
      if (item.classList.contains("topnav-link--locked")) return;
      if (item.dataset.view === "workspace") {
        showView("workspace");
        return;
      }
      showView("results", item.dataset.tab || "summary");
    });
  });

  document.getElementById("brandLink")?.addEventListener("click", (e) => {
    e.preventDefault();
    showView("workspace");
  });

  menuBtn?.addEventListener("click", () => {
    const open = topbar?.classList.toggle("topbar--menu-open");
    menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
  });

  clearInputBtn.addEventListener("click", clearInputOnly);
  resetBtn.addEventListener("click", resetAll);
  input.addEventListener("input", updateCharCount);

  window.addEventListener("resize", updateTabIndicator);

  button.addEventListener("click", () => {
    const text = input.value;

    if (text.trim() === "") {
      output.innerHTML = "<p>Please enter some notes.</p>";
      return;
    }

    output.innerHTML = "";
    setLoading(true);

    window.setTimeout(() => {
      try {
        renderResults(text);
      } catch (err) {
        console.error(err);
        output.innerHTML = "<p>Something went wrong while analyzing your notes. Try shorter or clearer text.</p>";
      }
      setLoading(false);
      showView("results", "summary");
    }, GENERATE_DELAY_MS);
  });

  updateCharCount();
  setActiveNav("workspace");
  setNavEnabled(false);
  requestAnimationFrame(updateTabIndicator);
});
