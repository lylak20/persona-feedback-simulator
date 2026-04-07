/**
 * Frontend entry script for Persona Feedback Simulator.
 * Collects form input, calls the backend simulation API, and renders results.
 */

document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('simulation-form');
  const productIdeaEl = document.getElementById('product-idea');
  const personaCards = document.querySelectorAll('#personas-container .persona-card');
  const runButton = document.getElementById('run-simulation');
  const statusEl = document.getElementById('status-message');
  const outputSection = document.getElementById('output-section');
  const debateContainer = document.getElementById('debate-container');
  const synthesisContainer = document.getElementById('synthesis-container');
  const historyListEl = document.getElementById('history-list');
  const clearHistoryBtn = document.getElementById('clear-history');

  const STORAGE_KEY = 'simulation-history';

  if (
    !form ||
    !productIdeaEl ||
    !runButton ||
    !statusEl ||
    !outputSection ||
    !debateContainer ||
    !synthesisContainer
  ) {
    // If the DOM changes, fail loudly for easier debugging.
    console.error('Missing required DOM elements for simulation UI.');
    return;
  }

  const personaInputs = document.querySelectorAll(
    '#personas-container .persona-card input'
  );

  function isLocalStorageAvailable() {
    try {
      const testKey = '__pfs_ls_test__';
      window.localStorage.setItem(testKey, '1');
      window.localStorage.removeItem(testKey);
      return true;
    } catch (err) {
      console.warn('localStorage is not available; persistence disabled.', {
        errorMessage: err?.message,
        error: err
      });
      return false;
    }
  }

  const canPersist = isLocalStorageAvailable();
  let activeHistoryId = null;
  let loadingProgressTimers = [];

  function clearLoadingProgressTimers() {
    loadingProgressTimers.forEach((id) => clearTimeout(id));
    loadingProgressTimers = [];
  }

  function clearStatus() {
    clearLoadingProgressTimers();
    statusEl.innerHTML = '';
    statusEl.removeAttribute('data-state');
    statusEl.removeAttribute('aria-busy');
  }

  /** Simple text status (warnings, etc.) */
  function setStatusText(message = '', state = '') {
    clearStatus();
    statusEl.textContent = message;
    if (state) statusEl.setAttribute('data-state', state);
  }

  function setFormDisabled(disabled) {
    form.classList.toggle('is-disabled', disabled);
    form.querySelectorAll('input, textarea, button').forEach((el) => {
      el.disabled = disabled;
    });
  }

  function showLoadingStatus() {
    clearLoadingProgressTimers();
    clearStatus();
    statusEl.setAttribute('data-state', 'loading');
    statusEl.setAttribute('aria-busy', 'true');

    const wrap = document.createElement('div');
    wrap.className = 'status-loading-wrap';

    const spinner = document.createElement('div');
    spinner.className = 'status-spinner';
    spinner.setAttribute('aria-hidden', 'true');

    const copy = document.createElement('div');
    copy.className = 'status-loading-copy';

    const line1 = document.createElement('p');
    line1.className = 'status-loading-line1';
    line1.textContent = 'AI personas are discussing your idea...';

    const line2 = document.createElement('p');
    line2.className = 'status-loading-line2';
    line2.textContent =
      'This usually takes 10–20 seconds.';

    copy.appendChild(line1);
    copy.appendChild(line2);
    wrap.appendChild(spinner);
    wrap.appendChild(copy);
    statusEl.appendChild(wrap);

    loadingProgressTimers.push(
      setTimeout(() => {
        line1.textContent = 'Still thinking...';
      }, 5000)
    );
    loadingProgressTimers.push(
      setTimeout(() => {
        line1.textContent = 'Almost done...';
      }, 15000)
    );
  }

  function mapHttpError(status, payload) {
    if (status === 401) {
      return 'API key issue. Please check your setup.';
    }
    if (status === 429) {
      return 'Too many requests. Please wait a minute and try again.';
    }
    const combined = `${payload?.error ?? ''} ${payload?.details ?? ''}`.toLowerCase();
    if (status === 500) {
      if (
        combined.includes('api key') ||
        (combined.includes('openai') && combined.includes('invalid'))
      ) {
        return 'API key issue. Please check your setup.';
      }
      return 'Something went wrong on the server. Please try again.';
    }
    if (payload?.error && typeof payload.error === 'string') {
      return payload.error;
    }
    return `Request failed (${status}).`;
  }

  function showErrorStatus(message, { showTryAgain = false } = {}) {
    clearStatus();
    statusEl.setAttribute('data-state', 'error');

    const inner = document.createElement('div');
    inner.className = 'status-error-inner';

    const row = document.createElement('div');
    row.className = 'status-error-row';

    const icon = document.createElement('span');
    icon.className = 'status-error-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '⚠';

    const p = document.createElement('p');
    p.className = 'status-error-text';
    p.textContent = message;

    row.appendChild(icon);
    row.appendChild(p);
    inner.appendChild(row);

    if (showTryAgain) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'try-again-button';
      btn.textContent = 'Try Again';
      btn.addEventListener('click', () => {
        clearStatus();
      });
      inner.appendChild(btn);
    }

    statusEl.appendChild(inner);
  }

  function showSuccessStatus() {
    clearStatus();
    statusEl.setAttribute('data-state', 'success');

    const inner = document.createElement('div');
    inner.className = 'status-success-inner';

    const icon = document.createElement('span');
    icon.className = 'status-success-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '✓';

    const text = document.createElement('span');
    text.textContent = 'Simulation complete';

    inner.appendChild(icon);
    inner.appendChild(text);
    statusEl.appendChild(inner);

    setTimeout(() => {
      if (statusEl.getAttribute('data-state') === 'success') {
        clearStatus();
      }
    }, 2200);
  }

  function getHistory() {
    if (!canPersist) return [];
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        console.warn('simulation-history is not an array; ignoring.', {
          parsedType: typeof parsed
        });
        return [];
      }
      return parsed;
    } catch (err) {
      console.error('Failed to read/parse simulation history from localStorage.', {
        key: STORAGE_KEY,
        errorMessage: err?.message,
        error: err
      });
      return [];
    }
  }

  function saveHistoryArray(history) {
    if (!canPersist) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
    } catch (err) {
      console.error('Failed to save simulation history to localStorage.', {
        key: STORAGE_KEY,
        errorMessage: err?.message,
        error: err
      });
    }
  }

  function saveToHistory(simulation) {
    if (!canPersist) return;
    try {
      const existing = getHistory();
      const next = [simulation, ...existing].slice(0, 20);
      saveHistoryArray(next);
    } catch (err) {
      console.error('Failed to append simulation to history.', {
        errorMessage: err?.message,
        error: err
      });
    }
  }

  function clearHistory() {
    if (!canPersist) return;
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch (err) {
      console.error('Failed to clear simulation history.', {
        key: STORAGE_KEY,
        errorMessage: err?.message,
        error: err
      });
    }
  }

  // Expose for console testing (per requirements)
  window.clearHistory = clearHistory;

  function formatTimestamp(sim) {
    if (typeof sim?.timestamp === 'string' && sim.timestamp.trim()) return sim.timestamp;
    if (typeof sim?.id === 'number') return new Date(sim.id).toLocaleString();
    return '';
  }

  function truncate(text, max = 90) {
    const s = String(text ?? '').trim();
    if (s.length <= max) return s;
    return `${s.slice(0, max)}...`;
  }

  function renderHistory() {
    if (!historyListEl) return;

    const history = getHistory();
    historyListEl.innerHTML = '';

    if (!canPersist) {
      const placeholder = document.createElement('div');
      placeholder.className = 'history-placeholder';
      placeholder.textContent =
        'History is unavailable in this browser session (storage blocked).';
      historyListEl.appendChild(placeholder);
      if (clearHistoryBtn) clearHistoryBtn.disabled = true;
      return;
    }

    if (history.length === 0) {
      const placeholder = document.createElement('div');
      placeholder.className = 'history-placeholder';
      placeholder.textContent = 'No simulations yet. Run your first one!';
      historyListEl.appendChild(placeholder);
      if (clearHistoryBtn) clearHistoryBtn.disabled = true;
      return;
    }

    if (clearHistoryBtn) clearHistoryBtn.disabled = false;

    history.forEach((sim) => {
      const item = document.createElement('div');
      item.className = 'history-item';
      item.setAttribute('role', 'button');
      item.setAttribute('tabindex', '0');
      item.dataset.id = String(sim.id);
      if (activeHistoryId && String(activeHistoryId) === String(sim.id)) {
        item.classList.add('is-active');
      }

      const meta = document.createElement('div');
      meta.className = 'history-meta';

      const ts = document.createElement('span');
      ts.textContent = formatTimestamp(sim);

      const count = document.createElement('span');
      const personaCount = Array.isArray(sim?.personas) ? sim.personas.length : 0;
      count.textContent = `${personaCount} personas`;

      meta.appendChild(ts);
      meta.appendChild(count);

      const idea = document.createElement('div');
      idea.className = 'history-idea';
      idea.textContent = truncate(sim?.productIdea ?? '', 100);

      const sub = document.createElement('div');
      sub.className = 'history-count';
      sub.textContent = 'Click to view debate';

      item.appendChild(meta);
      item.appendChild(idea);
      item.appendChild(sub);

      const activate = () => loadSimulation(sim.id);
      item.addEventListener('click', activate);
      item.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          activate();
        }
      });

      historyListEl.appendChild(item);
    });
  }

  function loadSimulation(id) {
    const history = getHistory();
    const sim = history.find((h) => String(h?.id) === String(id));

    if (!sim) {
      showErrorStatus('Could not find that simulation in history.', {
        showTryAgain: false
      });
      return;
    }

    activeHistoryId = sim.id;
    clearStatus();
    displayDebate(sim.debate || []);
    displaySynthesis(sim.synthesis || '');
    outputSection.classList.remove('hidden');
    requestAnimationFrame(() => outputSection.classList.add('is-visible'));
    renderHistory();

    // Bring results into view for convenience.
    outputSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Load history on page load
  renderHistory();

  if (!canPersist) {
    setStatusText(
      'Note: storage is unavailable in this browser session; history will not be saved.',
      'warning'
    );
  }

  form.addEventListener('input', () => {
    clearInlineErrors();
    clearStatus();
  });

  if (clearHistoryBtn) {
    clearHistoryBtn.addEventListener('click', () => {
      if (!canPersist) return;
      const ok = window.confirm('Are you sure you want to clear your simulation history?');
      if (!ok) return;
      clearHistory();
      activeHistoryId = null;
      renderHistory();
      outputSection.classList.add('hidden');
      outputSection.classList.remove('is-visible');
      clearStatus();
    });
  }

  function clearInlineErrors() {
    document.querySelectorAll('.field-error').forEach((el) => el.remove());
    document
      .querySelectorAll('.is-invalid')
      .forEach((el) => el.classList.remove('is-invalid'));
    personaCards.forEach((card) => card.classList.remove('persona-card--invalid'));
  }

  function showFieldError(inputEl, message) {
    inputEl.classList.add('is-invalid');
    const wrapper = inputEl.closest('.field') || inputEl.parentElement;
    const err = document.createElement('div');
    err.className = 'field-error';
    err.textContent = message;
    wrapper?.appendChild(err);
  }

  function collectPersonas() {
    const personas = [];

    personaCards.forEach((card, idx) => {
      const nameInput = card.querySelector(`input[name="persona-${idx + 1}-name"]`);
      const roleInput = card.querySelector(`input[name="persona-${idx + 1}-role"]`);
      const concernInput = card.querySelector(
        `input[name="persona-${idx + 1}-concern"]`
      );

      personas.push({
        name: (nameInput?.value ?? '').trim(),
        role: (roleInput?.value ?? '').trim(),
        concern: (concernInput?.value ?? '').trim()
      });
    });

    return personas;
  }

  const SPEAKER_PALETTE = [
    { badge: '#3b82f6', bubble: '#eff6ff' }, // blue
    { badge: '#10b981', bubble: '#ecfdf5' }, // green
    { badge: '#8b5cf6', bubble: '#f5f3ff' }, // purple
    { badge: '#f59e0b', bubble: '#fffbeb' }, // orange
    { badge: '#ec4899', bubble: '#fdf2f8' } // pink
  ];

  function displayDebate(debate) {
    debateContainer.innerHTML = '';

    const heading = document.createElement('h3');
    heading.className = 'output-heading';
    heading.textContent = 'The Debate';
    debateContainer.appendChild(heading);

    const list = document.createElement('div');
    list.className = 'debate-list';
    debateContainer.appendChild(list);

    const speakerColors = new Map();
    let paletteIdx = 0;

    debate.forEach((turn, idx) => {
      const speaker = String(turn?.speaker ?? 'Unknown');
      const message = String(turn?.message ?? '');

      if (!speakerColors.has(speaker)) {
        speakerColors.set(
          speaker,
          SPEAKER_PALETTE[paletteIdx % SPEAKER_PALETTE.length]
        );
        paletteIdx += 1;
      }

      const { badge, bubble } = speakerColors.get(speaker);

      const row = document.createElement('div');
      row.className = 'debate-message';
      row.classList.add(idx % 2 === 0 ? 'is-left' : 'is-right');

      const header = document.createElement('div');
      header.className = 'debate-message-header';

      const badgeEl = document.createElement('span');
      badgeEl.className = 'speaker-badge';
      badgeEl.textContent = speaker;
      badgeEl.style.background = badge;

      const body = document.createElement('div');
      body.className = 'message-bubble';
      body.style.background = bubble;
      body.textContent = message;

      header.appendChild(badgeEl);
      row.appendChild(header);
      row.appendChild(body);
      list.appendChild(row);
    });
  }

  function displaySynthesis(synthesis) {
    synthesisContainer.innerHTML = '';

    const card = document.createElement('div');
    card.className = 'synthesis-card';

    const h = document.createElement('h3');
    h.textContent = '💡 Key Tensions & Insights';

    const p = document.createElement('p');
    p.textContent = String(synthesis ?? '');

    card.appendChild(h);
    card.appendChild(p);
    synthesisContainer.appendChild(card);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearInlineErrors();
    clearStatus();

    const productIdea = String(productIdeaEl.value ?? '').trim();
    const personas = collectPersonas();

    // Validation
    let hasError = false;

    if (!productIdea) {
      hasError = true;
      showFieldError(productIdeaEl, 'Please describe your product idea.');
    }

    const filledNames = personas.filter((p) => p.name.length > 0).length;
    if (filledNames < 3) {
      hasError = true;
      personaCards.forEach((card, idx) => {
        const nameInput = card.querySelector(`input[name="persona-${idx + 1}-name"]`);
        if (nameInput && !(nameInput.value ?? '').trim()) {
          card.classList.add('persona-card--invalid');
          showFieldError(nameInput, 'Add a name (need 3+ filled personas).');
        }
      });
      setStatusText(
        'Please enter names for at least 3 personas. Highlighted cards still need a name.',
        'error'
      );
    }

    if (hasError) {
      outputSection.classList.add('hidden');
      return;
    }

    // Loading state
    outputSection.classList.add('hidden');
    outputSection.classList.remove('is-visible');
    debateContainer.innerHTML = '';
    synthesisContainer.innerHTML = '';
    runButton.textContent = 'Generating debate...';
    setFormDisabled(true);
    showLoadingStatus();

    try {
      const response = await fetch('/api/simulate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ productIdea, personas })
      });

      let payload = null;
      try {
        payload = await response.json();
      } catch {
        // ignore parse error; handled below
      }

      if (!response.ok) {
        const friendly = mapHttpError(response.status, payload);
        showErrorStatus(friendly, { showTryAgain: true });
        console.error('Simulation API error', {
          status: response.status,
          statusText: response.statusText,
          payload
        });
        return;
      }

      const debate = payload?.debate;
      const synthesis = payload?.synthesis;

      if (!Array.isArray(debate) || typeof synthesis !== 'string') {
        showErrorStatus(
          'Received an unexpected response from the server. Please try again.',
          { showTryAgain: true }
        );
        console.error('Unexpected simulation response shape', payload);
        return;
      }

      displayDebate(debate);
      displaySynthesis(synthesis);

      // Save successful simulation to history
      try {
        const readableTimestamp = new Date().toLocaleString();
        const trimmedIdea = productIdea.trim();
        const shortIdea =
          trimmedIdea.length > 100 ? `${trimmedIdea.slice(0, 100)}...` : trimmedIdea;
        const personaNamesUsed = personas.map((p) => p.name).filter(Boolean);

        saveToHistory({
          id: Date.now(),
          timestamp: readableTimestamp,
          productIdea: shortIdea,
          personas: personaNamesUsed,
          debate,
          synthesis
        });
        renderHistory();
      } catch (err) {
        console.error('Failed to construct/save simulation record.', {
          errorMessage: err?.message,
          error: err
        });
      }

      clearLoadingProgressTimers();
      clearStatus();
      outputSection.classList.remove('hidden');
      requestAnimationFrame(() => outputSection.classList.add('is-visible'));
      showSuccessStatus();
    } catch (err) {
      const isNetwork =
        err?.name === 'TypeError' ||
        /network|fetch|failed to fetch|load failed/i.test(String(err?.message ?? ''));
      showErrorStatus(
        isNetwork
          ? 'Cannot connect to server. Check your internet connection.'
          : 'Something went wrong while running the simulation.',
        { showTryAgain: true }
      );
      console.error('Simulation request failed', {
        errorMessage: err?.message,
        error: err,
        productIdeaLength: productIdea.length,
        personas
      });
    } finally {
      clearLoadingProgressTimers();
      setFormDisabled(false);
      runButton.textContent = 'Run Simulation';
    }
  });
});
