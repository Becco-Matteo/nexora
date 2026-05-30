/**
 * Local study assistant — always produces summary, quiz, and flashcards.
 */
const StudyEngine = (() => {
  const MIN_QUIZ = 4;
  const MIN_FLASHCARDS = 4;
  const MIN_BULLETS = 3;
  const MIN_CONCEPTS = 3;

  const STOP_WORDS = new Set([
    "a", "an", "the", "and", "or", "but", "if", "then", "when", "at", "by", "for",
    "with", "about", "into", "through", "during", "before", "after", "to", "from",
    "in", "out", "on", "off", "over", "under", "again", "very", "can", "will", "just",
    "should", "now", "it", "its", "this", "that", "these", "those", "i", "you", "he",
    "she", "we", "they", "what", "which", "who", "where", "why", "how", "is", "are",
    "was", "were", "be", "been", "being", "have", "has", "had", "do", "does", "did",
    "would", "could", "may", "might", "must", "also", "as", "of", "via", "per", "etc",
    "not", "no", "so", "than", "too", "all", "each", "some", "such", "only", "own",
  ]);

  const DEFINITION_VERBS =
    /\b(is|are|was|were|means|refers to|defined as|describes|represents|includes|involves)\b/i;

  function capitalize(s) {
    if (!s) return s;
    return s
      .split(/\s+/)
      .map((w) => {
        if (/^[A-Z]{2,}$/.test(w)) return w.toUpperCase();
        return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
      })
      .join(" ");
  }

  function normalize(text) {
    return text.replace(/\r\n/g, "\n").trim();
  }

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function wordTokens(text) {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9\s'-]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
  }

  /** Split input into study-worthy units: sentences, lines, bullets. */
  function segmentText(text) {
    const flat = text.replace(/\s+/g, " ").trim();
    const lines = text
      .split(/\n+/)
      .map((l) => l.replace(/^[\s•\-*>\d.)(]+/, "").trim())
      .filter((l) => l.length >= 3);

    const sentences = [];
    const pushSentence = (s) => {
      const t = s.replace(/\s+/g, " ").trim();
      if (t.length >= 8 && t.length <= 500) sentences.push(t);
    };

    flat.split(/(?<=[.!?])\s+/).forEach(pushSentence);

    lines.forEach((line) => {
      if (line.length >= 8 && !sentences.some((s) => s.includes(line) || line.includes(s))) {
        if (!/[.!?]$/.test(line)) pushSentence(line + ".");
        else pushSentence(line);
      }
    });

    text.split(/[,;]/).forEach((part) => {
      const t = part.trim();
      if (t.length >= 12 && t.length < 120 && !sentences.includes(t)) {
        pushSentence(/[.!?]$/.test(t) ? t : t + ".");
      }
    });

    if (!sentences.length && flat.length >= 3) {
      pushSentence(flat.length < 400 ? (/[.!?]$/.test(flat) ? flat : flat + ".") : flat.slice(0, 400) + ".");
    }

    const unique = [...new Set(sentences)];
    return { sentences: unique, lines, flat };
  }

  function extractPhrases(text) {
    const phrases = [];
    const patterns = [
      /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,3})\b/g,
      /\b([A-Z]{2,}(?:\s+[A-Z][a-z]+)?)\b/g,
    ];
    patterns.forEach((re) => {
      let m;
      while ((m = re.exec(text)) !== null) {
        const p = m[1].trim();
        if (p.length > 2) phrases.push(p);
      }
    });
    return phrases;
  }

  function termFrequency(sentences) {
    const freq = new Map();
    const docFreq = new Map();

    sentences.forEach((sentence) => {
      const seen = new Set();
      wordTokens(sentence).forEach((w) => {
        freq.set(w, (freq.get(w) || 0) + 1);
        seen.add(w);
      });
      seen.forEach((w) => docFreq.set(w, (docFreq.get(w) || 0) + 1));
    });

    const n = Math.max(sentences.length, 1);
    const scored = [];

    freq.forEach((tf, term) => {
      const df = docFreq.get(term) || 1;
      const idf = Math.log((n + 1) / (df + 0.5)) + 1;
      const score = tf * idf * (1 + Math.min(term.length / 6, 1.5));
      if (term.length >= 3) scored.push({ term, score, tf });
    });

    return scored.sort((a, b) => b.score - a.score);
  }

  function extractNgrams(sentences) {
    const counts = new Map();
    [2, 3].forEach((n) => {
      sentences.forEach((s) => {
        const words = wordTokens(s);
        for (let i = 0; i <= words.length - n; i++) {
          const gram = words.slice(i, i + n).join(" ");
          if (gram.length >= 5) counts.set(gram, (counts.get(gram) || 0) + 1);
        }
      });
    });
    return [...counts.entries()]
      .filter(([, c]) => c >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([term, tf]) => ({ term, score: tf * (term.includes(" ") ? 3 : 1.5), tf }));
  }

  function mergeConcepts(wordScores, phrases, ngrams, sentences) {
    const map = new Map();

    const add = (term, score) => {
      const cleaned = term.trim();
      if (!cleaned || cleaned.length < 3) return;
      const key = cleaned.toLowerCase();
      const display = cleaned.includes(" ") ? capitalize(cleaned) : capitalize(cleaned);
      const existing = map.get(key);
      if (!existing || existing.score < score) {
        map.set(key, { term: display, score });
      } else {
        existing.score += score * 0.25;
      }
    };

    wordScores.slice(0, 15).forEach(({ term, score }) => add(term, score));
    phrases.forEach((p) => add(p, 5));
    ngrams.forEach(({ term, score }) => {
      if (!/^(the|a|an|and|or|in|on|of|to)\s/i.test(term)) add(term, score);
    });

    let concepts = [...map.values()].sort((a, b) => b.score - a.score).slice(0, 10);

    if (concepts.length < MIN_CONCEPTS) {
      sentences.forEach((s) => {
        wordTokens(s)
          .filter((w) => w.length >= 4)
          .slice(0, 3)
          .forEach((w) => add(w, 2));
      });
      concepts = [...map.values()].sort((a, b) => b.score - a.score).slice(0, 10);
    }

    return concepts.slice(0, 8).map((c, i) => ({ ...c, rank: i + 1 }));
  }

  function extractDefinitions(sentences) {
    const defs = [];
    const seen = new Set();

    const push = (term, definition, sentence) => {
      const key = term.toLowerCase();
      if (seen.has(key) || definition.length < 8) return;
      seen.add(key);
      defs.push({
        term: term.replace(/^(the|a|an)\s+/i, "").trim(),
        definition: definition.replace(/\s+/g, " ").trim(),
        sentence,
      });
    };

    sentences.forEach((sentence) => {
      const patterns = [
        /^([^:]{2,55}):\s+(.{8,})$/,
        /^([^–—-]{2,50})\s*[-–—]\s*(.{8,})$/,
        /^(.{2,65}?)\s+(is|are|was|were|means|refers to|defined as)\s+(.{8,})$/i,
      ];

      const colon = sentence.match(patterns[0]);
      if (colon) {
        push(colon[1], colon[2], sentence);
        return;
      }
      const dash = sentence.match(patterns[1]);
      if (dash) {
        push(dash[1], dash[2], sentence);
        return;
      }
      const isM = sentence.match(patterns[2]);
      if (isM) push(isM[1], isM[3], sentence);
    });

    return defs;
  }

  function sentenceScore(sentence, concepts) {
    const lower = sentence.toLowerCase();
    let score = 0;
    concepts.forEach((c) => {
      if (lower.includes(c.term.toLowerCase())) score += c.score * 2;
    });
    score += Math.min(wordTokens(sentence).length / 6, 4);
    if (DEFINITION_VERBS.test(sentence)) score += 2.5;
    if (/\b(important|key|main|primary|essential|because|therefore|result|function|process)\b/i.test(sentence)) {
      score += 1.5;
    }
    return score;
  }

  function trimBullet(s, max = 180) {
    let b = s.replace(/\s+/g, " ").trim();
    if (b.length > max) b = b.slice(0, max - 1).trim() + "…";
    return b;
  }

  function buildSummary(sentences, concepts, flat) {
    const ranked = sentences
      .map((s, i) => ({ s, score: sentenceScore(s, concepts), i }))
      .sort((a, b) => b.score - a.score);

    let bullets = ranked
      .slice(0, Math.max(MIN_BULLETS, Math.ceil(sentences.length * 0.4)))
      .sort((a, b) => a.i - b.i)
      .map(({ s }) => trimBullet(s));

    bullets = [...new Set(bullets)];

    while (bullets.length < MIN_BULLETS && sentences.length > bullets.length) {
      const next = sentences.find((s) => !bullets.includes(trimBullet(s)));
      if (next) bullets.push(trimBullet(next));
      else break;
    }

    const topicLabel =
      concepts.length > 0
        ? concepts
            .slice(0, 4)
            .map((c) => c.term)
            .join(", ")
        : capitalize(flat.split(/\s+/).slice(0, 4).join(" "));

    const leadSentences = ranked
      .slice(0, 2)
      .sort((a, b) => a.i - b.i)
      .map(({ s }) => s);

    let overview = leadSentences.join(" ");
    if (!overview || overview.length < 20) {
      overview = `This study material covers ${topicLabel}. The points below capture the main ideas you should remember.`;
    } else if (concepts.length >= 1) {
      overview = `Main focus: ${topicLabel}. ${overview}`;
    }
    overview = trimBullet(overview, 380);

    const sections = [];
    if (concepts.length) {
      sections.push({
        title: "Key concepts",
        items: concepts.slice(0, 6).map((c) => c.term),
      });
    }
    if (bullets.length) {
      sections.push({ title: "Core ideas", items: bullets });
    }

    return { overview, bullets, sections, topicLabel };
  }

  function bestSentenceForTerm(term, sentences) {
    const t = term.toLowerCase();
    let best = null;
    let bestScore = -1;
    sentences.forEach((s) => {
      if (!s.toLowerCase().includes(t)) return;
      let sc = 0;
      if (DEFINITION_VERBS.test(s)) sc += 4;
      if (s.length > 30 && s.length < 250) sc += 2;
      if (sc > bestScore) {
        bestScore = sc;
        best = s;
      }
    });
    return best;
  }

  function answerFromConcept(concept, sentences, definitions) {
    const def = definitions.find((d) => d.term.toLowerCase() === concept.term.toLowerCase());
    if (def) return def.definition;
    const sent = bestSentenceForTerm(concept.term, sentences);
    if (sent) {
      const m = sent.match(
        new RegExp(`${escapeRegex(concept.term)}\\s+(?:is|are|means|refers to)\\s+(.+)`, "i")
      );
      if (m) return m[1].trim();
      return sent;
    }
    return `Review your notes on ${concept.term} and explain how it connects to the rest of the material.`;
  }

  function buildQuiz(sentences, concepts, definitions, topicLabel) {
    const questions = [];
    const used = new Set();

    const add = (question, hint, type = "comprehension") => {
      const key = question.toLowerCase().slice(0, 50);
      if (used.has(key) || questions.length >= 8) return false;
      used.add(key);
      questions.push({ question, hint, type });
      return true;
    };

    definitions.forEach((d) => {
      add(
        `What is ${d.term}?`,
        `Answer from your notes: "${trimBullet(d.definition, 100)}"`,
        "definition"
      );
    });

    concepts.forEach((c) => {
      const sent = bestSentenceForTerm(c.term, sentences);
      if (!sent) {
        add(
          `What should you know about ${c.term} in this topic?`,
          `It is one of the key ideas in ${topicLabel}.`,
          "recall"
        );
        return;
      }

      const re = new RegExp(`\\b(${escapeRegex(c.term)})\\b`, "i");
      if (re.test(sent)) {
        add(
          `Fill in the blank: ${sent.replace(re, "______")}`,
          `The missing term relates to ${c.term}.`,
          "cloze"
        );
      }

      if (/\bbecause\b/i.test(sent)) {
        add(`Why is ${c.term} important in this material?`, trimBullet(sent, 90), "analysis");
      } else if (DEFINITION_VERBS.test(sent)) {
        add(`Explain ${c.term} based on your notes.`, trimBullet(sent, 90), "explain");
      } else {
        add(
          `How does ${c.term} relate to the overall topic?`,
          `Refer to: "${trimBullet(sent, 80)}"`,
          "connection"
        );
      }
    });

    sentences.forEach((s) => {
      if (questions.length >= 8) return;
      if (/\b(step|steps|first|then|finally|process|stage|phase)\b/i.test(s)) {
        add("What sequence or process is described in your notes?", trimBullet(s, 85), "sequence");
      }
      if (/\b(example|such as|for instance|e\.g\.)\b/i.test(s)) {
        add("What example is given to illustrate the concept?", trimBullet(s, 85), "example");
      }
      if (/\b(difference|versus|vs\.|compared|unlike)\b/i.test(s)) {
        add("What comparison or contrast does the text make?", trimBullet(s, 85), "compare");
      }
    });

    let quizFill = 0;
    while (questions.length < MIN_QUIZ && quizFill < 10) {
      quizFill += 1;
      const c = concepts[quizFill % Math.max(concepts.length, 1)];
      const term = c?.term || topicLabel;
      const fillers = [
        [`List two important facts about ${term}.`, "Use your summary bullets as a guide.", "recall"],
        [`How would you teach ${term} to a classmate?`, "Focus on clarity and accuracy.", "teach"],
        [`What exam question could test ${topicLabel}?`, "Answer it using your notes.", "review"],
        [`How does ${term} connect to the main topic?`, "Link ideas across your material.", "synthesis"],
        [`What would change if ${term} were removed?`, "Think about dependencies.", "analysis"],
      ];
      const [q, h, t] = fillers[quizFill % fillers.length];
      if (!add(q, h, t)) continue;
    }

    return questions.slice(0, 8);
  }

  function buildFlashcards(sentences, concepts, definitions) {
    const cards = [];
    const used = new Set();

    const add = (question, answer) => {
      const key = question.toLowerCase().slice(0, 45);
      if (used.has(key)) return false;
      used.add(key);
      cards.push({
        question,
        answer: trimBullet(answer, 240),
      });
      return true;
    };

    definitions.forEach((d) => add(`What is ${d.term}?`, d.definition));

    concepts.forEach((c) => {
      add(`What is ${c.term}?`, answerFromConcept(c, sentences, definitions));
    });

    sentences.slice(0, 6).forEach((s) => {
      if (cards.length >= 10) return;
      const words = wordTokens(s).sort((a, b) => b.length - a.length);
      const focus = words[0];
      if (focus && focus.length >= 4) {
        add(`What does this statement mean? "${trimBullet(s, 70)}"`, s);
      }
    });

    let fillAttempts = 0;
    while (cards.length < MIN_FLASHCARDS && fillAttempts < 12) {
      fillAttempts += 1;
      const i = cards.length;
      const c = concepts[i % Math.max(concepts.length, 1)];
      if (!c) break;
      const variants = [
        [`What is ${c.term}?`, answerFromConcept(c, sentences, definitions)],
        [`Explain ${c.term} in your own words.`, answerFromConcept(c, sentences, definitions)],
        [`Why does ${c.term} matter in this topic?`, answerFromConcept(c, sentences, definitions)],
        [`Give one fact about ${c.term}.`, answerFromConcept(c, sentences, definitions)],
      ];
      const [q, a] = variants[fillAttempts % variants.length];
      if (!add(q, a)) continue;
    }

    if (cards.length < MIN_FLASHCARDS && sentences[0]) {
      add("What is the main idea of your notes?", sentences[0]);
    }

    return dedupeCards(cards).slice(0, 10);
  }

  function dedupeCards(cards) {
    const seen = new Set();
    return cards.filter((c) => {
      const k = c.question.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  function ensureConcepts(concepts, sentences, flat) {
    const map = new Map();
    concepts.forEach((c) => map.set(c.term.toLowerCase(), c));

    flat
      .split(/[,;]|\band\b/i)
      .map((p) => p.trim())
      .filter((p) => p.length >= 3 && p.length < 50)
      .forEach((part) => {
        const key = part.toLowerCase();
        if (!map.has(key)) map.set(key, { term: capitalize(part), score: 4 });
      });

    if (map.size < MIN_CONCEPTS) {
      wordTokens(flat)
        .filter((w) => w.length >= 3)
        .forEach((w) => {
          const key = w.toLowerCase();
          if (!map.has(key)) map.set(key, { term: capitalize(w), score: 1.5 });
        });
    }

    return [...map.values()].sort((a, b) => b.score - a.score).slice(0, 8);
  }

  function analyze(rawText) {
    const text = normalize(rawText);
    const { sentences, flat } = segmentText(text);
    const wordScores = termFrequency(sentences);
    const phrases = extractPhrases(text);
    const ngrams = extractNgrams(sentences);
    let concepts = mergeConcepts(wordScores, phrases, ngrams, sentences);
    concepts = ensureConcepts(concepts, sentences, flat);
    const definitions = extractDefinitions(sentences);
    const summary = buildSummary(sentences, concepts, flat);
    const topicLabel = summary.topicLabel || "this topic";
    const quiz = buildQuiz(sentences, concepts, definitions, topicLabel);
    const flashcards = buildFlashcards(sentences, concepts, definitions);

    const wordCount = flat.split(/\s+/).filter(Boolean).length;

    return {
      wordCount,
      sentenceCount: sentences.length,
      concepts,
      definitions,
      summary,
      quiz,
      flashcards,
    };
  }

  return { analyze };
})();

if (typeof window !== "undefined") window.StudyEngine = StudyEngine;
if (typeof globalThis !== "undefined") globalThis.StudyEngine = StudyEngine;
