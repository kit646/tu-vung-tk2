(() => {
  const allVocab = window.VOCAB_DATA || [];
  const vocabById = new Map(allVocab.map(item => [item.id, item]));
  const STORAGE_KEY = 'cambridge_vocab_mastered_v1';
  const THEME_KEY = 'cambridge_vocab_theme_v1';
  const SESSION_KEY = 'cambridge_vocab_session_v2';

  let masteredIds = new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'));
  let currentMode = 'list';
  let filteredVocab = [...allVocab];
  let scopes = {}; // { scopeKey: { fc: {...}, quiz: {...}, typing: {...} } }

  // Active states
  let fcList = [];
  let fcIndex = 0;

  let quizList = [];
  let quizIndex = 0;
  let quizScore = 0;
  let quizStreak = 0;
  let quizLocked = false;
  let quizChoicesIds = [];
  let quizSelectedId = null;

  let typeList = [];
  let typeIndex = 0;
  let typeScore = 0;
  let typeLocked = false;
  let typeLastStatus = null; // 'correct' | 'skipped' | null
  let typeAutoNextTimer = null;

  const isMobileTouch = () =>
    'ontouchstart' in window ||
    window.matchMedia('(pointer: coarse)').matches ||
    (navigator.maxTouchPoints > 0 && window.innerWidth <= 1024);

  // DOM refs
  const assignmentFilter = document.getElementById('assignmentFilter');
  const topicFilter = document.getElementById('topicFilter');
  const searchInput = document.getElementById('searchInput');
  const unmasteredOnly = document.getElementById('unmasteredOnly');
  const masteredCountEl = document.getElementById('masteredCount');
  const totalCountEl = document.getElementById('totalCount');
  const themeToggle = document.getElementById('themeToggle');
  const quizDirectionEl = document.getElementById('quizDirection');

  // Initialize theme
  if (localStorage.getItem(THEME_KEY) === 'dark') {
    document.body.classList.add('dark');
    themeToggle.textContent = '☀️';
  }

  themeToggle.addEventListener('click', () => {
    const isDark = document.body.classList.toggle('dark');
    themeToggle.textContent = isDark ? '☀️' : '🌙';
    localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
  });

  function getScopeKey() {
    return `${assignmentFilter.value}::${topicFilter.value}::${unmasteredOnly.checked ? '1' : '0'}`;
  }

  function getQuizScopeKey() {
    return `${getScopeKey()}::${quizDirectionEl.value}`;
  }

  function saveSession() {
    const sk = getScopeKey();
    const qsk = getQuizScopeKey();
    if (!scopes[sk]) scopes[sk] = {};
    if (!scopes[qsk]) scopes[qsk] = {};

    scopes[sk].fc = {
      ids: fcList.map(x => x.id),
      index: fcIndex
    };
    scopes[qsk].quiz = {
      ids: quizList.map(x => x.id),
      index: quizIndex,
      score: quizScore,
      streak: quizStreak,
      locked: quizLocked,
      choicesIds: quizChoicesIds,
      selectedId: quizSelectedId
    };
    scopes[sk].typing = {
      ids: typeList.map(x => x.id),
      index: typeIndex,
      score: typeScore,
      locked: typeLocked,
      lastStatus: typeLastStatus
    };

    const payload = {
      currentMode,
      assignment: assignmentFilter.value,
      topic: topicFilter.value,
      search: searchInput.value,
      unmasteredOnly: unmasteredOnly.checked,
      quizDirection: quizDirectionEl.value,
      scopes
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(payload));
  }

  function loadSession() {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    } catch {
      return null;
    }
  }

  function resolveIds(ids) {
    if (!Array.isArray(ids)) return [];
    return ids.map(id => vocabById.get(id)).filter(Boolean);
  }

  function restoreScopeStates() {
    const sk = getScopeKey();
    const qsk = getQuizScopeKey();
    const s = scopes[sk] || {};
    const qs = scopes[qsk] || {};

    if (s.fc && Array.isArray(s.fc.ids) && s.fc.ids.length) {
      fcList = resolveIds(s.fc.ids);
      fcIndex = Number.isInteger(s.fc.index) ? s.fc.index : 0;
    } else {
      fcList = [...filteredVocab];
      fcIndex = 0;
    }

    if (qs.quiz && Array.isArray(qs.quiz.ids) && qs.quiz.ids.length) {
      quizList = resolveIds(qs.quiz.ids);
      quizIndex = Number.isInteger(qs.quiz.index) ? qs.quiz.index : 0;
      quizScore = Number.isInteger(qs.quiz.score) ? qs.quiz.score : 0;
      quizStreak = Number.isInteger(qs.quiz.streak) ? qs.quiz.streak : 0;
      quizLocked = Boolean(qs.quiz.locked);
      quizChoicesIds = Array.isArray(qs.quiz.choicesIds) ? qs.quiz.choicesIds : [];
      quizSelectedId = qs.quiz.selectedId || null;
    } else {
      quizList = shuffleArray(filteredVocab).slice(0, 15);
      quizIndex = 0;
      quizScore = 0;
      quizStreak = 0;
      quizLocked = false;
      quizChoicesIds = [];
      quizSelectedId = null;
    }

    if (s.typing && Array.isArray(s.typing.ids) && s.typing.ids.length) {
      typeList = resolveIds(s.typing.ids);
      typeIndex = Number.isInteger(s.typing.index) ? s.typing.index : 0;
      typeScore = Number.isInteger(s.typing.score) ? s.typing.score : 0;
      typeLocked = Boolean(s.typing.locked);
      typeLastStatus = s.typing.lastStatus || null;
    } else {
      typeList = shuffleArray(filteredVocab).slice(0, 15);
      typeIndex = 0;
      typeScore = 0;
      typeLocked = false;
      typeLastStatus = null;
    }
  }

  // Speech synthesis helper
  function speak(text) {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const clean = text.replace(/→/g, ', ').replace(/\//g, ' ');
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = 'en-GB';
    utter.rate = 0.92;
    window.speechSynthesis.speak(utter);
  }

  function saveMastered() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...masteredIds]));
    updateProgressHeader();
  }

  function updateProgressHeader() {
    totalCountEl.textContent = allVocab.length;
    masteredCountEl.textContent = masteredIds.size;
  }

  function populateTopics() {
    const selectedAssign = assignmentFilter.value;
    const topics = new Set();
    allVocab.forEach(item => {
      if (selectedAssign === 'all' || String(item.assignment) === selectedAssign) {
        topics.add(item.topic);
      }
    });
    const prev = topicFilter.value;
    topicFilter.innerHTML = '<option value="all">Tất cả chủ đề</option>';
    [...topics].forEach(t => {
      const opt = document.createElement('option');
      opt.value = t;
      opt.textContent = t;
      topicFilter.appendChild(opt);
    });
    if ([...topics].includes(prev)) {
      topicFilter.value = prev;
    } else {
      topicFilter.value = 'all';
    }
  }

  function computeFilteredVocab() {
    const aVal = assignmentFilter.value;
    const tVal = topicFilter.value;
    const q = searchInput.value.trim().toLowerCase();
    const onlyUnmastered = unmasteredOnly.checked;

    filteredVocab = allVocab.filter(item => {
      if (aVal !== 'all' && String(item.assignment) !== aVal) return false;
      if (tVal !== 'all' && item.topic !== tVal) return false;
      if (onlyUnmastered && masteredIds.has(item.id)) return false;
      if (q) {
        const hay = `${item.word} ${item.meaning} ${item.example} ${item.topic}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function applyFilters() {
    computeFilteredVocab();
    renderList();
    restoreScopeStates();
    if (currentMode === 'flashcard') renderFlashcard();
    if (currentMode === 'quiz') renderQuizQuestion();
    if (currentMode === 'typing') renderTypingQuestion();
    saveSession();
  }

  // ==================== 1. LIST VIEW ====================
  function renderList() {
    const grid = document.getElementById('vocabGrid');
    const countEl = document.getElementById('listResultCount');
    countEl.textContent = `Hiển thị ${filteredVocab.length} / ${allVocab.length} từ`;

    if (filteredVocab.length === 0) {
      grid.innerHTML = '<div class="empty-state">Không tìm thấy từ vựng nào phù hợp với bộ lọc.</div>';
      return;
    }

    grid.innerHTML = '';
    filteredVocab.forEach(item => {
      const isMastered = masteredIds.has(item.id);
      const card = document.createElement('article');
      card.className = `vocab-card${isMastered ? ' mastered' : ''}`;
      card.innerHTML = `
        <div class="vc-top">
          <div class="vc-badges">
            <span class="badge">${item.assignment === 'tk2' ? 'Đề TK2' : 'Assgn ' + item.assignment}</span>
            <span class="badge pos">${item.pos}</span>
          </div>
          <div class="vc-actions">
            <button class="mini-btn speak-btn" title="Phát âm">🔊</button>
            <button class="mini-btn master-btn ${isMastered ? 'active' : ''}" title="Đánh dấu đã thuộc">
              ${isMastered ? '✓ Đã thuộc' : '○ Học'}
            </button>
          </div>
        </div>
        <div>
          <div class="vc-word">${item.word}</div>
          <div class="vc-ipa">${item.ipa}</div>
        </div>
        <div class="vc-meaning">${item.meaning}</div>
        <div class="vc-example">"${item.example}"</div>
        ${item.exampleVi ? `<div class="vc-example-vi">↳ ${item.exampleVi}</div>` : ''}
      `;

      card.querySelector('.speak-btn').addEventListener('click', () => speak(item.word));
      card.querySelector('.master-btn').addEventListener('click', () => {
        if (masteredIds.has(item.id)) masteredIds.delete(item.id);
        else masteredIds.add(item.id);
        saveMastered();
        computeFilteredVocab();
        renderList();
        saveSession();
      });

      grid.appendChild(card);
    });
  }

  // ==================== 2. FLASHCARD VIEW ====================
  const flashcardEl = document.getElementById('flashcard');

  function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function initFlashcards(shuffle = false) {
    fcList = shuffle ? shuffleArray(filteredVocab) : [...filteredVocab];
    fcIndex = 0;
    renderFlashcard();
    saveSession();
  }

  function renderFlashcard() {
    flashcardEl.classList.remove('flipped');
    const counter = document.getElementById('fcCounter');
    const masterBtn = document.getElementById('fcMasterBtn');

    if (fcList.length === 0) {
      counter.textContent = '0 / 0';
      document.getElementById('fcWord').textContent = 'Không có thẻ nào';
      document.getElementById('fcIpa').textContent = '';
      document.getElementById('fcPos').textContent = '-';
      document.getElementById('fcMeaning').textContent = 'Hãy đổi bộ lọc để tiếp tục';
      document.getElementById('fcExample').textContent = '';
      document.getElementById('fcExampleVi').textContent = '';
      return;
    }

    if (fcIndex >= fcList.length) fcIndex = 0;
    const item = fcList[fcIndex];
    counter.textContent = `${fcIndex + 1} / ${fcList.length}`;
    const assignLabel = item.assignment === 'tk2' ? 'Đề TK2' : `Assignment ${item.assignment}`;
    document.getElementById('fcTopicFront').textContent = `${assignLabel} • ${item.topic}`;
    document.getElementById('fcTopicBack').textContent = `${assignLabel} • ${item.topic}`;
    document.getElementById('fcWord').textContent = item.word;
    document.getElementById('fcIpa').textContent = item.ipa;
    document.getElementById('fcPos').textContent = item.pos;
    document.getElementById('fcMeaning').textContent = item.meaning;
    document.getElementById('fcExample').textContent = `"${item.example}"`;
    document.getElementById('fcExampleVi').textContent = item.exampleVi ? `↳ ${item.exampleVi}` : '';

    const isMastered = masteredIds.has(item.id);
    masterBtn.classList.toggle('active', isMastered);
    masterBtn.textContent = isMastered ? '✓ Đã thuộc (M)' : '○ Đánh dấu thuộc (M)';
  }

  flashcardEl.addEventListener('click', () => flashcardEl.classList.toggle('flipped'));
  document.getElementById('fcFlipBtn').addEventListener('click', () => flashcardEl.classList.toggle('flipped'));
  document.getElementById('fcPrevBtn').addEventListener('click', () => {
    if (!fcList.length) return;
    fcIndex = (fcIndex - 1 + fcList.length) % fcList.length;
    renderFlashcard();
    saveSession();
  });
  document.getElementById('fcNextBtn').addEventListener('click', () => {
    if (!fcList.length) return;
    fcIndex = (fcIndex + 1) % fcList.length;
    renderFlashcard();
    saveSession();
  });
  document.getElementById('fcShuffleBtn').addEventListener('click', () => initFlashcards(true));
  document.getElementById('fcSpeakBtn').addEventListener('click', () => {
    if (fcList[fcIndex]) speak(fcList[fcIndex].word);
  });
  document.getElementById('fcMasterBtn').addEventListener('click', () => {
    const item = fcList[fcIndex];
    if (!item) return;
    if (masteredIds.has(item.id)) masteredIds.delete(item.id);
    else masteredIds.add(item.id);
    saveMastered();
    renderFlashcard();
    saveSession();
  });

  // ==================== 3. QUIZ VIEW ====================
  function initQuiz() {
    quizList = shuffleArray(filteredVocab).slice(0, 15);
    quizIndex = 0;
    quizScore = 0;
    quizStreak = 0;
    quizLocked = false;
    quizChoicesIds = [];
    quizSelectedId = null;
    renderQuizQuestion();
    saveSession();
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function renderQuizQuestion() {
    const dir = quizDirectionEl.value;
    const optionsEl = document.getElementById('quizOptions');
    const feedbackEl = document.getElementById('quizFeedback');
    const nextBtn = document.getElementById('quizNextBtn');

    document.getElementById('quizScore').textContent = quizScore;
    document.getElementById('quizStreak').textContent = quizStreak;

    if (quizList.length === 0) {
      feedbackEl.className = 'feedback-banner hidden';
      nextBtn.classList.add('hidden');
      document.getElementById('quizCounter').textContent = '0 / 0';
      document.getElementById('quizPrompt').textContent = 'Không đủ từ vựng cho bài kiểm tra';
      document.getElementById('quizSubPrompt').textContent = '';
      optionsEl.innerHTML = '';
      return;
    }

    if (quizIndex >= quizList.length) {
      feedbackEl.className = 'feedback-banner hidden';
      nextBtn.classList.add('hidden');
      document.getElementById('quizCounter').textContent = 'Hoàn thành!';
      document.getElementById('quizTopic').textContent = 'Kết quả';
      document.getElementById('quizPrompt').textContent = `Bạn đạt ${quizScore} / ${quizList.length} điểm!`;
      document.getElementById('quizSubPrompt').textContent = 'Nhấn "Làm bài mới" để luyện tập thêm.';
      optionsEl.innerHTML = '';
      return;
    }

    const item = quizList[quizIndex];
    document.getElementById('quizCounter').textContent = `Câu ${quizIndex + 1} / ${quizList.length}`;
    document.getElementById('quizTopic').textContent = `${item.assignment === 'tk2' ? 'Đề TK2' : 'Assignment ' + item.assignment} • ${item.topic}`;

    const speakBtn = document.getElementById('quizSpeakBtn');
    if (dir === 'en-vi') {
      document.getElementById('quizPrompt').textContent = item.word;
      document.getElementById('quizSubPrompt').textContent = item.ipa;
      speakBtn.classList.remove('hidden');
    } else if (dir === 'vi-en') {
      document.getElementById('quizPrompt').textContent = item.meaning;
      document.getElementById('quizSubPrompt').textContent = `(${item.pos})`;
      speakBtn.classList.add('hidden');
    } else {
      const targetWord = item.word.includes('→') ? item.word.split('→')[1].trim() : item.word;
      const blanked = item.example.replace(new RegExp(escapeRegExp(targetWord), 'i'), '_____');
      document.getElementById('quizPrompt').textContent = blanked;
      document.getElementById('quizSubPrompt').textContent = `Nghĩa: ${item.meaning}`;
      speakBtn.classList.add('hidden');
    }

    let choices = resolveIds(quizChoicesIds);
    if (choices.length !== 4 || !choices.some(c => c.id === item.id)) {
      const distractors = shuffleArray(allVocab.filter(v => v.id !== item.id)).slice(0, 3);
      choices = shuffleArray([item, ...distractors]);
      quizChoicesIds = choices.map(c => c.id);
      saveSession();
    }

    optionsEl.innerHTML = '';
    choices.forEach(choice => {
      const btn = document.createElement('button');
      btn.className = 'quiz-opt';
      btn.textContent = dir === 'en-vi' ? choice.meaning : choice.word;
      if (quizLocked) {
        if (choice.id === item.id) btn.classList.add('correct');
        else if (choice.id === quizSelectedId) btn.classList.add('wrong');
      }
      btn.addEventListener('click', () => {
        if (quizLocked) return;
        quizLocked = true;
        quizSelectedId = choice.id;
        const isCorrect = choice.id === item.id;
        if (isCorrect) {
          btn.classList.add('correct');
          quizScore++;
          quizStreak++;
          feedbackEl.textContent = `Chính xác! "${item.word}" = ${item.meaning}`;
          feedbackEl.className = 'feedback-banner success';
        } else {
          btn.classList.add('wrong');
          quizStreak = 0;
          [...optionsEl.children].forEach(b => {
            if (b.textContent === (dir === 'en-vi' ? item.meaning : item.word)) {
              b.classList.add('correct');
            }
          });
          feedbackEl.textContent = `Chưa đúng. Đáp án là: "${item.word}" (${item.meaning})`;
          feedbackEl.className = 'feedback-banner error';
        }
        document.getElementById('quizScore').textContent = quizScore;
        document.getElementById('quizStreak').textContent = quizStreak;
        nextBtn.classList.remove('hidden');
        saveSession();
      });
      optionsEl.appendChild(btn);
    });

    if (quizLocked) {
      const isCorrect = quizSelectedId === item.id;
      feedbackEl.textContent = isCorrect
        ? `Chính xác! "${item.word}" = ${item.meaning}`
        : `Chưa đúng. Đáp án là: "${item.word}" (${item.meaning})`;
      feedbackEl.className = `feedback-banner ${isCorrect ? 'success' : 'error'}`;
      nextBtn.classList.remove('hidden');
    } else {
      feedbackEl.className = 'feedback-banner hidden';
      nextBtn.classList.add('hidden');
    }
  }

  document.getElementById('quizSpeakBtn').addEventListener('click', () => {
    if (quizList[quizIndex]) speak(quizList[quizIndex].word);
  });
  document.getElementById('quizNextBtn').addEventListener('click', () => {
    quizIndex++;
    quizLocked = false;
    quizChoicesIds = [];
    quizSelectedId = null;
    renderQuizQuestion();
    saveSession();
  });
  document.getElementById('quizRestartBtn').addEventListener('click', initQuiz);
  document.getElementById('quizResetBtn').addEventListener('click', () => {
    if (!confirm('Bạn có chắc muốn xóa toàn bộ tiến độ Trắc nghiệm đã lưu?')) return;
    Object.keys(scopes).forEach(k => {
      if (scopes[k] && scopes[k].quiz) delete scopes[k].quiz;
    });
    initQuiz();
  });
  quizDirectionEl.addEventListener('change', () => {
    restoreScopeStates();
    renderQuizQuestion();
    saveSession();
  });

  // ==================== 4. TYPING VIEW ====================
  function getTargetWord(item) {
    if (item.word.includes('→')) return item.word.split('→')[1].trim();
    if (item.word.includes('/')) return item.word.split('/')[0].trim();
    return item.word;
  }

  function initTyping() {
    typeList = shuffleArray(filteredVocab).slice(0, 15);
    typeIndex = 0;
    typeScore = 0;
    typeLocked = false;
    typeLastStatus = null;
    renderTypingQuestion();
    saveSession();
  }

  function renderTypingQuestion() {
    const feedbackEl = document.getElementById('typeFeedback');
    const nextBtn = document.getElementById('typeNextBtn');
    const skipBtn = document.getElementById('typeSkipBtn');
    const input = document.getElementById('typeInput');

    document.getElementById('typeScore').textContent = typeScore;
    document.getElementById('typeHintText').textContent = '';

    if (typeList.length === 0) {
      feedbackEl.className = 'feedback-banner hidden';
      nextBtn.classList.add('hidden');
      document.getElementById('typeCounter').textContent = '0 / 0';
      document.getElementById('typeMeaning').textContent = 'Không có từ nào phù hợp';
      document.getElementById('typeExampleBlank').textContent = '';
      return;
    }

    if (typeIndex >= typeList.length) {
      feedbackEl.className = 'feedback-banner hidden';
      nextBtn.classList.add('hidden');
      document.getElementById('typeCounter').textContent = 'Hoàn thành!';
      document.getElementById('typeTopic').textContent = 'Kết quả';
      document.getElementById('typeMeaning').textContent = `Bạn gõ đúng ${typeScore} / ${typeList.length} từ!`;
      document.getElementById('typeExampleBlank').textContent = 'Nhấn "Trộn lại" để tiếp tục.';
      input.value = '';
      input.disabled = true;
      skipBtn.classList.add('hidden');
      return;
    }

    const item = typeList[typeIndex];
    const target = getTargetWord(item);
    const blanked = item.example.replace(new RegExp(escapeRegExp(target), 'i'), '_____');

    document.getElementById('typeCounter').textContent = `Từ ${typeIndex + 1} / ${typeList.length}`;
    document.getElementById('typeTopic').textContent = `${item.assignment === 'tk2' ? 'Đề TK2' : 'Assignment ' + item.assignment} • ${item.topic}`;
    document.getElementById('typeMeaning').textContent = item.meaning;
    document.getElementById('typeExampleBlank').textContent = blanked;

    if (typeLocked) {
      input.value = target;
      input.disabled = true;
      skipBtn.classList.add('hidden');
      nextBtn.classList.remove('hidden');
      feedbackEl.textContent = typeLastStatus === 'correct'
        ? `Chính xác! ${item.word} (${item.ipa})`
        : `Đáp án đúng là: "${target}" (${item.ipa})`;
      feedbackEl.className = `feedback-banner ${typeLastStatus === 'correct' ? 'success' : 'error'}`;
    } else {
      input.value = '';
      input.disabled = false;
      feedbackEl.className = 'feedback-banner hidden';
      nextBtn.classList.add('hidden');
      skipBtn.classList.remove('hidden');
      input.focus();
    }
  }

  function handleTypeSubmit() {
    if (typeLocked || !typeList[typeIndex]) return;
    const item = typeList[typeIndex];
    const target = getTargetWord(item).toLowerCase();
    const val = document.getElementById('typeInput').value.trim().toLowerCase();
    if (!val) return;

    const feedbackEl = document.getElementById('typeFeedback');
    const nextBtn = document.getElementById('typeNextBtn');
    const skipBtn = document.getElementById('typeSkipBtn');

    if (val === target || val === item.word.toLowerCase()) {
      typeLocked = true;
      typeLastStatus = 'correct';
      typeScore++;
      document.getElementById('typeScore').textContent = typeScore;
      feedbackEl.textContent = `Chính xác! ${item.word} (${item.ipa})`;
      feedbackEl.className = 'feedback-banner success';
      nextBtn.classList.remove('hidden');
      skipBtn.classList.add('hidden');
      saveSession();
      if (isMobileTouch()) {
        clearTimeout(typeAutoNextTimer);
        typeAutoNextTimer = setTimeout(() => {
          if (currentMode === 'typing' && typeLocked && typeLastStatus === 'correct') {
            document.getElementById('typeNextBtn').click();
          }
        }, 350);
      }
    } else {
      feedbackEl.textContent = 'Chưa chính xác, hãy thử lại hoặc bấm Gợi ý!';
      feedbackEl.className = 'feedback-banner error';
    }
  }

  document.getElementById('typeForm').addEventListener('submit', e => {
    e.preventDefault();
    handleTypeSubmit();
  });

  document.getElementById('typeInput').addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.keyCode === 13) {
      e.preventDefault();
      if (typeLocked) {
        document.getElementById('typeNextBtn').click();
      } else {
        handleTypeSubmit();
      }
    }
  });

  document.getElementById('typeHintBtn').addEventListener('click', () => {
    if (!typeList[typeIndex]) return;
    const target = getTargetWord(typeList[typeIndex]);
    const masked = target.split('').map((ch, i) => (i === 0 || ch === ' ' ? ch : '_')).join(' ');
    document.getElementById('typeHintText').textContent = masked;
  });

  document.getElementById('typeSpeakBtn').addEventListener('click', () => {
    if (typeList[typeIndex]) speak(getTargetWord(typeList[typeIndex]));
  });

  document.getElementById('typeSkipBtn').addEventListener('click', () => {
    if (!typeList[typeIndex]) return;
    typeLocked = true;
    typeLastStatus = 'skipped';
    const item = typeList[typeIndex];
    const feedbackEl = document.getElementById('typeFeedback');
    feedbackEl.textContent = `Đáp án đúng là: "${getTargetWord(item)}" (${item.ipa})`;
    feedbackEl.className = 'feedback-banner error';
    document.getElementById('typeNextBtn').classList.remove('hidden');
    document.getElementById('typeSkipBtn').classList.add('hidden');
    saveSession();
  });

  document.getElementById('typeNextBtn').addEventListener('click', () => {
    clearTimeout(typeAutoNextTimer);
    typeIndex++;
    typeLocked = false;
    typeLastStatus = null;
    renderTypingQuestion();
    saveSession();
  });
  document.getElementById('typeRestartBtn').addEventListener('click', initTyping);
  document.getElementById('typeResetBtn').addEventListener('click', () => {
    if (!confirm('Bạn có chắc muốn xóa toàn bộ tiến độ Luyện gõ đã lưu?')) return;
    Object.keys(scopes).forEach(k => {
      if (scopes[k] && scopes[k].typing) delete scopes[k].typing;
    });
    initTyping();
  });

  // ==================== NAVIGATION & EVENTS ====================
  function switchMode(mode) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === `view-${mode}`));
    currentMode = mode;
    document.getElementById('searchGroup').style.display = currentMode === 'list' ? 'flex' : 'none';

    if (currentMode === 'flashcard') renderFlashcard();
    if (currentMode === 'quiz') renderQuizQuestion();
    if (currentMode === 'typing') renderTypingQuestion();
    saveSession();
  }

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchMode(btn.dataset.mode));
  });

  assignmentFilter.addEventListener('change', () => {
    populateTopics();
    applyFilters();
  });
  topicFilter.addEventListener('change', applyFilters);
  searchInput.addEventListener('input', () => {
    computeFilteredVocab();
    renderList();
    saveSession();
  });
  unmasteredOnly.addEventListener('change', applyFilters);

  document.getElementById('resetProgressBtn').addEventListener('click', () => {
    if (confirm('Bạn có chắc muốn xóa toàn bộ trạng thái "Đã thuộc"?')) {
      masteredIds.clear();
      saveMastered();
      applyFilters();
    }
  });

  // Keyboard shortcuts for flashcards & typing
  document.addEventListener('keydown', e => {
    if (currentMode === 'typing') {
      if (!typeList[typeIndex]) return;
      if ((e.key === '/' || (e.code === 'Enter' && e.shiftKey)) && !typeLocked) {
        e.preventDefault();
        document.getElementById('typeSkipBtn').click();
        return;
      }
      if (e.code === 'Enter' && typeLocked) {
        e.preventDefault();
        document.getElementById('typeNextBtn').click();
        return;
      }
    }

    if (currentMode !== 'flashcard' || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.code === 'Space') {
      e.preventDefault();
      flashcardEl.classList.toggle('flipped');
    } else if (e.code === 'ArrowRight') {
      document.getElementById('fcNextBtn').click();
    } else if (e.code === 'ArrowLeft') {
      document.getElementById('fcPrevBtn').click();
    } else if (e.key.toLowerCase() === 's') {
      document.getElementById('fcSpeakBtn').click();
    } else if (e.key.toLowerCase() === 'm') {
      document.getElementById('fcMasterBtn').click();
    }
  });

  // Boot & restore previous session if available
  updateProgressHeader();
  const saved = loadSession();
  if (saved) {
    if (saved.assignment) assignmentFilter.value = saved.assignment;
    populateTopics();
    if (saved.topic) topicFilter.value = saved.topic;
    if (saved.search) searchInput.value = saved.search;
    if (typeof saved.unmasteredOnly === 'boolean') unmasteredOnly.checked = saved.unmasteredOnly;
    if (saved.quizDirection) quizDirectionEl.value = saved.quizDirection;
    if (saved.scopes && typeof saved.scopes === 'object') scopes = saved.scopes;

    computeFilteredVocab();
    renderList();
    restoreScopeStates();
    switchMode(saved.currentMode || 'list');
  } else {
    populateTopics();
    applyFilters();
  }
})();
