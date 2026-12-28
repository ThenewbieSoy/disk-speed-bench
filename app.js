/* ==========================================================================
   Local Storage Speed Tester & Comparator
   100% client-side · File System Access API · Canvas 2D · localStorage · i18n
   ========================================================================== */

(() => {
  'use strict';

  // --- Constants ---
  const MIB = 1024 * 1024;
  const TEMP_FILENAME = 'bench_tmp.bin';
  const HISTORY_KEY = 'storage_speed_bench_history_v1';
  const LANG_KEY = 'storage_speed_bench_lang_v1';
  const DEFAULT_LANG = 'en';
  const SAMPLE_INTERVAL_MS = 250;
  const SUSTAINED_MIN_DURATION_SEC = 6;
  const MAX_HISTORY_ITEMS = 50;

  const I18N = window.I18N || {};

  // Reference speed tiers (MB/s real-world sequential ranges)
  const REFERENCE_TIERS = [
    { nameKey: 'tierUsb2Name', noteKey: 'tierUsb2Note', min: 20, max: 40 },
    { nameKey: 'tierSdName', noteKey: 'tierSdNote', min: 30, max: 95 },
    { nameKey: 'tierHddName', noteKey: 'tierHddNote', min: 80, max: 180 },
    { nameKey: 'tierUsb3Name', noteKey: 'tierUsb3Note', min: 120, max: 420 },
    { nameKey: 'tierSataName', noteKey: 'tierSataNote', min: 400, max: 560 },
    { nameKey: 'tierUsb32Name', noteKey: 'tierUsb32Note', min: 700, max: 1050 },
    { nameKey: 'tierNvmeName', noteKey: 'tierNvmeNote', min: 1500, max: 5000 }
  ];
  const REF_LOG_MIN = Math.log10(10);
  const REF_LOG_MAX = Math.log10(6000);

  // --- Application state ---
  const state = {
    lang: DEFAULT_LANG,
    isSupported: typeof window.showDirectoryPicker === 'function',
    dirHandle: null,
    isRunning: false,
    cancelRequested: false,
    cachedBuffer: null,
    cachedBufferMB: 0,
    writePoints: [], // { t: sec, speed: MB/s }
    readPoints: [],  // { t: sec, speed: MB/s }
    sustainedWriteLine: null,
    lastWriteSpeed: null,
    lastReadSpeed: null,
    lastWriteStats: null,
    lastReadStats: null,
    lastIncludeRead: true,
    refSpeed: null,
    currentPhase: 'idle',
    phaseOptions: {},
    progressState: {
      percent: 0,
      labelKey: 'progressReady',
      labelParams: {},
      bytes: 0,
      elapsedMs: 0
    },
    statusState: null, // { key, params, type }
    history: []
  };

  // --- DOM references ---
  const dom = {
    metaDescription: document.getElementById('metaDescription'),
    langSelect: document.getElementById('langSelect'),
    unsupportedBanner: document.getElementById('unsupportedBanner'),
    pickFolderBtn: document.getElementById('pickFolderBtn'),
    selectedFolderName: document.getElementById('selectedFolderName'),
    folderBadge: document.getElementById('folderBadge'),
    chunkSizeSelect: document.getElementById('chunkSizeSelect'),
    modeSelect: document.getElementById('modeSelect'),
    runLabelInput: document.getElementById('runLabelInput'),
    includeReadCheckbox: document.getElementById('includeReadCheckbox'),
    startBtn: document.getElementById('startBtn'),
    cancelBtn: document.getElementById('cancelBtn'),
    statusMessage: document.getElementById('statusMessage'),

    livePhaseText: document.getElementById('livePhaseText'),
    phaseSteps: Array.from(document.querySelectorAll('.phase-step')),
    progressLabel: document.getElementById('progressLabel'),
    progressPercent: document.getElementById('progressPercent'),
    progressBarTrack: document.getElementById('progressBarTrack'),
    progressBarFill: document.getElementById('progressBarFill'),
    progressBytes: document.getElementById('progressBytes'),
    progressElapsed: document.getElementById('progressElapsed'),

    writeSpeedVal: document.getElementById('writeSpeedVal'),
    writeSpeedSub: document.getElementById('writeSpeedSub'),
    writeMinMax: document.getElementById('writeMinMax'),
    readSpeedVal: document.getElementById('readSpeedVal'),
    readSpeedSub: document.getElementById('readSpeedSub'),
    readMinMax: document.getElementById('readMinMax'),
    gbMinVal: document.getElementById('gbMinVal'),
    gbMinSub: document.getElementById('gbMinSub'),
    gbHourVal: document.getElementById('gbHourVal'),
    gbHourSub: document.getElementById('gbHourSub'),

    speedChart: document.getElementById('speedChart'),

    calcSizeGb: document.getElementById('calcSizeGb'),
    calcSpeedMbs: document.getElementById('calcSpeedMbs'),
    calcTargetLabel: document.getElementById('calcTargetLabel'),
    calcEtaOutput: document.getElementById('calcEtaOutput'),
    calcRateMin: document.getElementById('calcRateMin'),
    calcRateHour: document.getElementById('calcRateHour'),
    useWriteSpeedBtn: document.getElementById('useWriteSpeedBtn'),
    useReadSpeedBtn: document.getElementById('useReadSpeedBtn'),
    sizePresetChips: Array.from(document.querySelectorAll('.chip[data-gb]')),

    referenceList: document.getElementById('referenceList'),
    refMatchBadge: document.getElementById('refMatchBadge'),

    clearHistoryBtn: document.getElementById('clearHistoryBtn'),
    historyEmpty: document.getElementById('historyEmpty'),
    historyTableWrap: document.getElementById('historyTableWrap'),
    historyTableBody: document.getElementById('historyTableBody')
  };

  // --- Internationalization (i18n) helpers ---
  function getDict(lang = state.lang) {
    return I18N[lang] || I18N[DEFAULT_LANG] || {};
  }

  function t(key, params = {}) {
    const dict = getDict();
    const fallback = I18N[DEFAULT_LANG] || {};
    let str = dict[key] !== undefined ? dict[key] : (fallback[key] !== undefined ? fallback[key] : key);
    if (params && typeof str === 'string') {
      Object.keys(params).forEach((k) => {
        str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(params[k]));
      });
    }
    return str;
  }

  function loadSavedLanguage() {
    try {
      const saved = localStorage.getItem(LANG_KEY);
      if (saved && Object.prototype.hasOwnProperty.call(I18N, saved)) {
        return saved;
      }
    } catch {
      // Ignore storage access errors
    }
    return DEFAULT_LANG;
  }

  function saveLanguage(lang) {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      // Ignore storage access errors
    }
  }

  function applyLanguage(lang, persist = true) {
    const resolved = Object.prototype.hasOwnProperty.call(I18N, lang) ? lang : DEFAULT_LANG;
    state.lang = resolved;
    if (persist) {
      saveLanguage(resolved);
    }

    const dict = getDict(resolved);
    document.documentElement.lang = resolved;
    document.documentElement.dir = dict.dir === 'rtl' ? 'rtl' : 'ltr';
    document.title = t('pageTitle');
    if (dom.metaDescription) {
      dom.metaDescription.setAttribute('content', t('metaDescription'));
    }
    if (dom.langSelect && dom.langSelect.value !== resolved) {
      dom.langSelect.value = resolved;
    }

    // Static text nodes
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (key) el.textContent = t(key);
    });

    // Static HTML nodes (controlled internal dictionary strings only)
    document.querySelectorAll('[data-i18n-html]').forEach((el) => {
      const key = el.getAttribute('data-i18n-html');
      if (key) el.innerHTML = t(key);
    });

    // Placeholders, titles, aria-labels
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const key = el.getAttribute('data-i18n-placeholder');
      if (key) el.setAttribute('placeholder', t(key));
    });

    document.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const key = el.getAttribute('data-i18n-title');
      if (key) el.setAttribute('title', t(key));
    });

    document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      const key = el.getAttribute('data-i18n-aria');
      if (key) el.setAttribute('aria-label', t(key));
    });

    // Re-render all dynamic UI sections in the active language
    updateFolderHeaderUI();
    setPhase(state.currentPhase, state.phaseOptions);
    renderProgressState();
    renderKPIsFromState();
    renderStatusState();
    updateCalculator();
    renderReferenceTable(state.refSpeed);
    renderHistory();
    drawChart();
  }

  function updateFolderHeaderUI() {
    if (!state.isSupported) {
      dom.folderBadge.textContent = t('folderBadgeUnsupported');
      dom.folderBadge.className = 'badge badge-warning';
      dom.selectedFolderName.textContent = t('selectedFolderNone');
    } else if (state.dirHandle) {
      dom.folderBadge.textContent = t('folderBadgeReady');
      dom.folderBadge.className = 'badge badge-success';
      dom.selectedFolderName.textContent = state.dirHandle.name;
    } else {
      dom.folderBadge.textContent = t('folderBadgeNone');
      dom.folderBadge.className = 'badge badge-muted';
      dom.selectedFolderName.textContent = t('selectedFolderNone');
    }
  }

  // --- Formatting & math utilities ---
  function formatSpeed(val) {
    if (val === null || val === undefined || !Number.isFinite(val)) return '—';
    if (val >= 1000) return val.toFixed(0);
    if (val >= 100) return val.toFixed(1);
    return val.toFixed(2);
  }

  function formatBytesMB(bytes) {
    const mb = bytes / MIB;
    if (mb >= 1024) {
      return `${(mb / 1024).toFixed(2)} GB`;
    }
    return `${mb.toFixed(1)} MB`;
  }

  function calcGbPerMin(mbs) {
    return (mbs * 60) / 1024;
  }

  function calcGbPerHour(mbs) {
    return (mbs * 3600) / 1024;
  }

  function formatDuration(totalSeconds) {
    if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '—';
    if (totalSeconds < 1) return t('lessThanOneSec');
    const secs = Math.round(totalSeconds);
    const hours = Math.floor(secs / 3600);
    const mins = Math.floor((secs % 3600) / 60);
    const remSecs = secs % 60;
    const hU = t('unitHourShort');
    const mU = t('unitMinShort');
    const sU = t('unitSecShort');
    if (hours > 0) {
      return `${hours} ${hU} ${mins} ${mU} ${remSecs} ${sU}`;
    }
    if (mins > 0) {
      return `${mins} ${mU} ${remSecs} ${sU}`;
    }
    return `${remSecs} ${sU}`;
  }

  function formatDate(isoString) {
    const locale = getDict().locale || 'en-US';
    try {
      const d = new Date(isoString);
      if (Number.isNaN(d.getTime())) return String(isoString);
      return d.toLocaleString(locale, {
        day: '2-digit',
        month: '2-digit',
        year: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      try {
        return new Date(isoString).toLocaleString('en-US');
      } catch {
        return String(isoString);
      }
    }
  }

  function formatModeLocalized(modeType, modeAmount, legacyModeLabel) {
    if (modeType === 'size' && Number.isFinite(modeAmount) && modeAmount > 0) {
      return modeAmount >= 1024 ? `${(modeAmount / 1024).toFixed(0)} GB` : `${modeAmount} MB`;
    }
    if (modeType === 'time' && Number.isFinite(modeAmount) && modeAmount > 0) {
      if (modeAmount >= 60 && modeAmount % 60 === 0) {
        return `${modeAmount / 60} ${t('unitMinShort')}`;
      }
      return `${modeAmount} ${t('unitSecShort')}`;
    }
    return legacyModeLabel ? String(legacyModeLabel) : '—';
  }

  function nextFrame() {
    return new Promise((resolve) => requestAnimationFrame(resolve));
  }

  function parseModeValue(value) {
    const [type, rawAmount] = value.split(':');
    const amount = Number(rawAmount);
    if (type === 'size') {
      return { type: 'size', amount, targetBytes: amount * MIB, targetMs: 0 };
    }
    return { type: 'time', amount, targetBytes: 0, targetMs: amount * 1000 };
  }

  // --- Status messages ---
  function showStatus(key, type = 'info', params = {}) {
    state.statusState = { key, params, type };
    renderStatusState();
  }

  function renderStatusState() {
    if (!state.statusState) {
      dom.statusMessage.classList.add('hidden');
      return;
    }
    const { key, params, type } = state.statusState;
    dom.statusMessage.textContent = t(key, params);
    dom.statusMessage.className = 'status-message';
    if (type === 'error') dom.statusMessage.classList.add('status-error');
    else if (type === 'warning') dom.statusMessage.classList.add('status-warning');
    else if (type === 'success') dom.statusMessage.classList.add('status-success');
    dom.statusMessage.classList.remove('hidden');
  }

  function hideStatus() {
    state.statusState = null;
    dom.statusMessage.classList.add('hidden');
  }

  // --- Phases & progress ---
  function setPhase(activePhase, options = {}) {
    state.currentPhase = activePhase;
    state.phaseOptions = options || {};

    const order = ['buffer', 'write', 'read', 'cleanup'];
    const activeIndex = order.indexOf(activePhase);

    dom.phaseSteps.forEach((stepEl) => {
      const phase = stepEl.dataset.phase;
      const idx = order.indexOf(phase);
      stepEl.classList.remove('active', 'done', 'skipped');

      if (phase === 'read' && options.skipRead) {
        stepEl.classList.add('skipped');
        return;
      }

      if (activePhase === 'done') {
        stepEl.classList.add('done');
      } else if (activePhase === 'idle') {
        // No active state
      } else if (idx < activeIndex) {
        stepEl.classList.add('done');
      } else if (idx === activeIndex) {
        stepEl.classList.add('active');
      }
    });

    const labels = {
      idle: { key: 'phaseIdle', cls: 'badge badge-muted' },
      buffer: { key: 'phaseBuffer', cls: 'badge badge-accent' },
      write: { key: 'phaseWrite', cls: 'badge badge-accent' },
      read: { key: 'phaseRead', cls: 'badge badge-accent' },
      cleanup: { key: 'phaseCleanup', cls: 'badge badge-warning' },
      done: { key: 'phaseDone', cls: 'badge badge-success' },
      cancelled: { key: 'phaseCancelled', cls: 'badge badge-warning' },
      error: { key: 'phaseError', cls: 'badge badge-warning' }
    };
    const badge = labels[activePhase] || labels.idle;
    dom.livePhaseText.textContent = t(badge.key);
    dom.livePhaseText.className = badge.cls;
  }

  function updateProgress(percent, labelKey, labelParams, bytesTransferred, elapsedMs) {
    state.progressState = {
      percent,
      labelKey,
      labelParams: labelParams || {},
      bytes: bytesTransferred,
      elapsedMs
    };
    renderProgressState();
  }

  function renderProgressState() {
    const p = state.progressState;
    const clamped = Math.max(0, Math.min(100, p.percent));
    dom.progressLabel.textContent = t(p.labelKey, p.labelParams);
    dom.progressPercent.textContent = `${Math.round(clamped)}%`;
    dom.progressBarFill.style.width = `${clamped.toFixed(1)}%`;
    dom.progressBarTrack.setAttribute('aria-valuenow', String(Math.round(clamped)));
    dom.progressBytes.textContent = t('progressTransferred', { amount: formatBytesMB(p.bytes) });
    dom.progressElapsed.textContent = `${(p.elapsedMs / 1000).toFixed(1)} ${t('unitSecShort')}`;
  }

  function setControlsDisabled(running) {
    dom.pickFolderBtn.disabled = running || !state.isSupported;
    dom.chunkSizeSelect.disabled = running || !state.isSupported;
    dom.modeSelect.disabled = running || !state.isSupported;
    dom.runLabelInput.disabled = running || !state.isSupported;
    dom.includeReadCheckbox.disabled = running || !state.isSupported;
    dom.startBtn.disabled = running || !state.isSupported || !state.dirHandle;
    dom.cancelBtn.disabled = !running;
  }

  // --- Reusable non-compressible buffer (xorshift32) ---
  function releaseCachedBuffer() {
    state.cachedBuffer = null;
    state.cachedBufferMB = 0;
  }

  async function getReusableBuffer(chunkSizeMB) {
    if (state.cachedBuffer && state.cachedBufferMB === chunkSizeMB) {
      return state.cachedBuffer;
    }

    // Explicitly release previous buffer before allocating a new size
    releaseCachedBuffer();

    const totalBytes = chunkSizeMB * MIB;
    const buffer = new Uint8Array(totalBytes);
    const view32 = new Uint32Array(buffer.buffer);

    let seed = 0x9e3779b9;
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      const seedArr = new Uint32Array(1);
      window.crypto.getRandomValues(seedArr);
      seed = seedArr[0] || seed;
    }

    const sliceWords = (4 * MIB) / 4;
    let x = seed >>> 0;
    for (let offset = 0; offset < view32.length; offset += sliceWords) {
      if (state.cancelRequested) {
        throw new DOMException('Cancelled by user.', 'AbortError');
      }
      const end = Math.min(offset + sliceWords, view32.length);
      for (let i = offset; i < end; i++) {
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        view32[i] = x >>> 0;
      }
      const pct = (end / view32.length) * 100;
      updateProgress(pct, 'progressGenBuffer', { size: chunkSizeMB }, 0, 0);
      await nextFrame();
    }

    state.cachedBuffer = buffer;
    state.cachedBufferMB = chunkSizeMB;
    return buffer;
  }

  // --- Real statistics calculation ---
  function computeStats(samples, totalBytes, totalMs) {
    const totalSec = Math.max(totalMs / 1000, 0.001);
    const avg = (totalBytes / MIB) / totalSec;

    const instSpeeds = [];
    for (let i = 1; i < samples.length; i++) {
      const dt = (samples[i].tMs - samples[i - 1].tMs) / 1000;
      const dBytes = samples[i].bytes - samples[i - 1].bytes;
      if (dt >= 0.05 && dBytes > 0) {
        instSpeeds.push((dBytes / MIB) / dt);
      }
    }

    const min = instSpeeds.length > 0 ? Math.min(...instSpeeds) : avg;
    const max = instSpeeds.length > 0 ? Math.max(...instSpeeds) : avg;

    let sustained = avg;
    let isSustainedDistinct = false;
    if (totalSec >= SUSTAINED_MIN_DURATION_SEC && samples.length >= 3) {
      const cutoffMs = Math.min(3000, totalMs * 0.15);
      const baseSample = samples.find((s) => s.tMs >= cutoffMs);
      const lastSample = samples[samples.length - 1];
      if (baseSample && lastSample && (lastSample.tMs - baseSample.tMs) >= 1000) {
        const dtSec = (lastSample.tMs - baseSample.tMs) / 1000;
        const dBytes = lastSample.bytes - baseSample.bytes;
        if (dBytes > 0) {
          sustained = (dBytes / MIB) / dtSec;
          isSustainedDistinct = true;
        }
      }
    }

    return {
      avg,
      sustained,
      isSustainedDistinct,
      min,
      max,
      totalSec,
      totalBytes
    };
  }

  // --- KPI cards ---
  function resetKPIs() {
    state.lastWriteStats = null;
    state.lastReadStats = null;
    renderKPIsFromState();
  }

  function renderKPIsFromState() {
    if (state.lastWriteStats) {
      updateWriteKPI(state.lastWriteStats, null, false);
    } else {
      dom.writeSpeedVal.textContent = '—';
      dom.writeSpeedSub.textContent = t('kpiDefaultSub');
      dom.writeMinMax.textContent = t('kpiDefaultMinMax');
      dom.gbMinVal.textContent = '—';
      dom.gbMinSub.textContent = t('kpiBasedOnSustained');
      dom.gbHourVal.textContent = '—';
    }

    if (state.lastReadStats) {
      updateReadKPI(state.lastReadStats, null, false);
    } else {
      dom.readSpeedVal.textContent = '—';
      dom.readSpeedSub.textContent = t('kpiDefaultSub');
      dom.readMinMax.textContent = t('kpiDefaultMinMax');
      if (state.lastWriteStats && !state.lastIncludeRead) {
        dom.gbHourSub.textContent = t('kpiWriteOnlyMode');
      } else {
        dom.gbHourSub.textContent = t('kpiReadHourDefault');
      }
    }
  }

  function updateWriteKPI(stats, liveInstant = null, store = true) {
    if (store) state.lastWriteStats = stats;
    const primary = liveInstant !== null ? liveInstant : stats.sustained;
    dom.writeSpeedVal.textContent = formatSpeed(primary);
    const sustLabel = stats.isSustainedDistinct ? t('kpiSustained') : t('kpiAvgShort');
    dom.writeSpeedSub.textContent = `${sustLabel}: ${formatSpeed(stats.sustained)} · ${t('kpiAvg')}: ${formatSpeed(stats.avg)}`;
    dom.writeMinMax.textContent = `${t('kpiMin')}: ${formatSpeed(stats.min)} · ${t('kpiMax')}: ${formatSpeed(stats.max)} MB/s`;

    const baseSpeed = stats.sustained;
    dom.gbMinVal.textContent = calcGbPerMin(baseSpeed).toFixed(2);
    dom.gbMinSub.textContent = stats.isSustainedDistinct
      ? t('kpiBasedOnSustained')
      : t('kpiBasedOnAvg');
    dom.gbHourVal.textContent = calcGbPerHour(baseSpeed).toFixed(1);
  }

  function updateReadKPI(stats, liveInstant = null, store = true) {
    if (store) state.lastReadStats = stats;
    const primary = liveInstant !== null ? liveInstant : stats.sustained;
    dom.readSpeedVal.textContent = formatSpeed(primary);
    const sustLabel = stats.isSustainedDistinct ? t('kpiSustained') : t('kpiAvgShort');
    dom.readSpeedSub.textContent = `${sustLabel}: ${formatSpeed(stats.sustained)} · ${t('kpiAvg')}: ${formatSpeed(stats.avg)}`;
    dom.readMinMax.textContent = `${t('kpiMin')}: ${formatSpeed(stats.min)} · ${t('kpiMax')}: ${formatSpeed(stats.max)} MB/s`;
    dom.gbHourSub.textContent = t('kpiReadHour', { val: calcGbPerHour(stats.sustained).toFixed(1) });
  }

  // --- Pure Canvas 2D real-time chart ---
  function drawChart() {
    const canvas = dom.speedChart;
    const container = canvas.parentElement;
    if (!container) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width <= 0 || height <= 0) return;

    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const pad = { top: 18, right: 18, bottom: 28, left: 54 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const allPoints = [...state.writePoints, ...state.readPoints];
    if (allPoints.length === 0) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const y = pad.top + (plotH / 4) * i;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();
      }
      ctx.fillStyle = '#6f7d96';
      ctx.font = '13px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t('chartEmpty'), width / 2, height / 2);
      return;
    }

    const maxT = Math.max(2, ...allPoints.map((p) => p.t));
    let maxY = Math.max(10, ...allPoints.map((p) => p.speed));
    if (state.sustainedWriteLine) {
      maxY = Math.max(maxY, state.sustainedWriteLine);
    }
    const magnitude = Math.pow(10, Math.floor(Math.log10(maxY)));
    maxY = Math.ceil((maxY * 1.12) / (magnitude / 2)) * (magnitude / 2);

    const xOf = (timeSec) => pad.left + (timeSec / maxT) * plotW;
    const yOf = (val) => pad.top + plotH - (Math.min(val, maxY) / maxY) * plotH;

    // Horizontal grid & Y labels
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const yTicks = 4;
    for (let i = 0; i <= yTicks; i++) {
      const val = (maxY / yTicks) * i;
      const y = yOf(val);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();

      ctx.fillStyle = '#7f8ea8';
      ctx.fillText(val >= 100 ? val.toFixed(0) : val.toFixed(1), pad.left - 8, y);
    }

    // X axis labels (seconds)
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const secUnit = t('unitSecShort');
    const xTicks = 5;
    for (let i = 0; i <= xTicks; i++) {
      const tVal = (maxT / xTicks) * i;
      const x = xOf(tVal);
      ctx.fillStyle = '#7f8ea8';
      ctx.fillText(`${tVal.toFixed(1)}${secUnit}`, x, pad.top + plotH + 8);
    }

    function drawSeries(points, strokeColor, fillTopColor) {
      if (points.length === 0) return;

      if (points.length >= 2) {
        const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
        grad.addColorStop(0, fillTopColor);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(xOf(points[0].t), pad.top + plotH);
        for (const pt of points) {
          ctx.lineTo(xOf(pt.t), yOf(pt.speed));
        }
        ctx.lineTo(xOf(points[points.length - 1].t), pad.top + plotH);
        ctx.closePath();
        ctx.fill();
      }

      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      points.forEach((pt, idx) => {
        const x = xOf(pt.t);
        const y = yOf(pt.speed);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      const last = points[points.length - 1];
      ctx.fillStyle = strokeColor;
      ctx.beginPath();
      ctx.arc(xOf(last.t), yOf(last.speed), 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    drawSeries(state.writePoints, '#38bdf8', 'rgba(56, 189, 248, 0.22)');
    drawSeries(state.readPoints, '#34d399', 'rgba(52, 211, 153, 0.20)');

    if (state.sustainedWriteLine && state.sustainedWriteLine > 0) {
      const y = yOf(state.sustainedWriteLine);
      ctx.save();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();
      ctx.restore();
    }
  }

  // --- Folder picker ---
  async function handlePickFolder() {
    if (!state.isSupported) return;
    hideStatus();
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      state.dirHandle = handle;
      updateFolderHeaderUI();
      setControlsDisabled(false);
    } catch (err) {
      if (err && err.name === 'AbortError') {
        showStatus('statusPickerCancelled', 'info');
      } else if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
        showStatus('statusPickerDenied', 'error');
      } else {
        showStatus('statusPickerError', 'error', { error: err?.message || String(err) });
      }
    }
  }

  // --- Safe cleanup of bench_tmp.bin ---
  async function cleanupTempFile(dirHandle) {
    if (!dirHandle) return { ok: true };
    try {
      await dirHandle.removeEntry(TEMP_FILENAME);
      return { ok: true };
    } catch (err) {
      if (err && err.name === 'NotFoundError') {
        return { ok: true };
      }
      return { ok: false, error: err };
    }
  }

  // --- Main benchmark engine ---
  async function runBenchmark() {
    if (!state.dirHandle || state.isRunning) return;

    const chunkSizeMB = Number(dom.chunkSizeSelect.value) || 16;
    const mode = parseModeValue(dom.modeSelect.value);
    const includeRead = dom.includeReadCheckbox.checked;
    const userLabel = dom.runLabelInput.value.trim();

    state.isRunning = true;
    state.cancelRequested = false;
    state.writePoints = [];
    state.readPoints = [];
    state.sustainedWriteLine = null;
    state.lastIncludeRead = includeRead;

    hideStatus();
    resetKPIs();
    setControlsDisabled(true);
    drawChart();

    let fileCreated = false;
    let writable = null;
    let reader = null;
    let writeStats = null;
    let readStats = null;
    let bytesWritten = 0;
    let runError = null;

    try {
      if (typeof state.dirHandle.queryPermission === 'function') {
        let perm = await state.dirHandle.queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted' && typeof state.dirHandle.requestPermission === 'function') {
          perm = await state.dirHandle.requestPermission({ mode: 'readwrite' });
        }
        if (perm !== 'granted') {
          throw new DOMException('Write permission denied.', 'NotAllowedError');
        }
      }

      // PHASE 1: Prepare reusable buffer
      setPhase('buffer', { skipRead: !includeRead });
      updateProgress(0, 'progressGenBuffer', { size: chunkSizeMB }, 0, 0);
      const buffer = await getReusableBuffer(chunkSizeMB);

      if (state.cancelRequested) {
        throw new DOMException('Cancelled by user.', 'AbortError');
      }

      // PHASE 2: Sequential write
      setPhase('write', { skipRead: !includeRead });
      updateProgress(0, 'progressCreatingFile', { file: TEMP_FILENAME }, 0, 0);

      const fileHandle = await state.dirHandle.getFileHandle(TEMP_FILENAME, { create: true });
      fileCreated = true;
      writable = await fileHandle.createWritable();

      const writeSamples = [{ bytes: 0, tMs: 0 }];
      const tWriteStart = performance.now();
      let lastSampleMs = 0;
      let lastSampleBytes = 0;
      let lastUiUpdateMs = 0;

      while (!state.cancelRequested) {
        const elapsedMs = performance.now() - tWriteStart;
        if (mode.type === 'size' && bytesWritten >= mode.targetBytes) break;
        if (mode.type === 'time' && elapsedMs >= mode.targetMs) break;

        let chunkToWrite = buffer;
        if (mode.type === 'size') {
          const remaining = mode.targetBytes - bytesWritten;
          if (remaining < buffer.byteLength) {
            chunkToWrite = buffer.subarray(0, remaining);
          }
        }

        await writable.write(chunkToWrite);
        bytesWritten += chunkToWrite.byteLength;

        const nowMs = performance.now() - tWriteStart;
        if (nowMs - lastSampleMs >= SAMPLE_INTERVAL_MS) {
          const dtSec = (nowMs - lastSampleMs) / 1000;
          const instSpeed = ((bytesWritten - lastSampleBytes) / MIB) / Math.max(dtSec, 0.001);
          writeSamples.push({ bytes: bytesWritten, tMs: nowMs });
          state.writePoints.push({ t: nowMs / 1000, speed: instSpeed });

          lastSampleMs = nowMs;
          lastSampleBytes = bytesWritten;

          if (nowMs - lastUiUpdateMs >= SAMPLE_INTERVAL_MS) {
            const pct = mode.type === 'size'
              ? (bytesWritten / mode.targetBytes) * 100
              : (nowMs / mode.targetMs) * 100;
            const partialStats = computeStats(writeSamples, bytesWritten, nowMs);
            updateProgress(pct, 'progressWriting', {}, bytesWritten, nowMs);
            updateWriteKPI(partialStats, instSpeed);
            drawChart();
            lastUiUpdateMs = nowMs;
            await nextFrame();
          }
        }
      }

      if (state.cancelRequested) {
        try {
          await writable.abort();
        } catch {
          try { await writable.close(); } catch { /* ignore */ }
        }
        writable = null;
        throw new DOMException('Stopped by user.', 'AbortError');
      }

      // Flush and close WritableStream BEFORE stopping the write timer
      updateProgress(99, 'progressFlushing', {}, bytesWritten, performance.now() - tWriteStart);
      await writable.close();
      writable = null;

      const tWriteEndMs = performance.now() - tWriteStart;
      if (tWriteEndMs > lastSampleMs) {
        const dtSec = (tWriteEndMs - lastSampleMs) / 1000;
        const dBytes = bytesWritten - lastSampleBytes;
        writeSamples.push({ bytes: bytesWritten, tMs: tWriteEndMs });
        if (dtSec >= 0.05 && dBytes > 0) {
          state.writePoints.push({ t: tWriteEndMs / 1000, speed: (dBytes / MIB) / dtSec });
        }
      }

      writeStats = computeStats(writeSamples, bytesWritten, tWriteEndMs);
      if (state.writePoints.length === 0 && bytesWritten > 0) {
        state.writePoints.push(
          { t: 0, speed: writeStats.avg },
          { t: Math.max(tWriteEndMs / 1000, 0.01), speed: writeStats.avg }
        );
      }
      state.sustainedWriteLine = writeStats.sustained;
      updateProgress(100, 'progressWriteDone', {}, bytesWritten, tWriteEndMs);
      updateWriteKPI(writeStats);
      if (!includeRead) {
        dom.gbHourSub.textContent = t('kpiWriteOnlyMode');
      }
      drawChart();

      // PHASE 3: Sequential read (optional)
      if (includeRead && bytesWritten > 0 && !state.cancelRequested) {
        setPhase('read');
        updateProgress(0, 'progressReadStart', {}, 0, 0);

        const file = await fileHandle.getFile();
        const totalToRead = file.size;
        reader = file.stream().getReader();

        const readSamples = [{ bytes: 0, tMs: 0 }];
        const tReadStart = performance.now();
        let bytesRead = 0;
        let lastReadSampleMs = 0;
        let lastReadSampleBytes = 0;
        let lastReadUiMs = 0;

        while (!state.cancelRequested) {
          const { done, value } = await reader.read();
          if (done) break;
          bytesRead += value.byteLength;

          const nowMs = performance.now() - tReadStart;
          if (nowMs - lastReadSampleMs >= SAMPLE_INTERVAL_MS) {
            const dtSec = (nowMs - lastReadSampleMs) / 1000;
            const instSpeed = ((bytesRead - lastReadSampleBytes) / MIB) / Math.max(dtSec, 0.001);
            readSamples.push({ bytes: bytesRead, tMs: nowMs });
            state.readPoints.push({ t: nowMs / 1000, speed: instSpeed });

            lastReadSampleMs = nowMs;
            lastReadSampleBytes = bytesRead;

            if (nowMs - lastReadUiMs >= SAMPLE_INTERVAL_MS) {
              const pct = totalToRead > 0 ? (bytesRead / totalToRead) * 100 : 100;
              const partialReadStats = computeStats(readSamples, bytesRead, nowMs);
              updateProgress(pct, 'progressReading', {}, bytesRead, nowMs);
              updateReadKPI(partialReadStats, instSpeed);
              drawChart();
              lastReadUiMs = nowMs;
              await nextFrame();
            }
          }
        }

        if (state.cancelRequested) {
          try { await reader.cancel(); } catch { /* ignore */ }
          reader = null;
          throw new DOMException('Stopped by user.', 'AbortError');
        }

        reader = null;
        const tReadEndMs = performance.now() - tReadStart;
        if (tReadEndMs > lastReadSampleMs) {
          const dtSec = (tReadEndMs - lastReadSampleMs) / 1000;
          const dBytes = bytesRead - lastReadSampleBytes;
          readSamples.push({ bytes: bytesRead, tMs: tReadEndMs });
          if (dtSec >= 0.05 && dBytes > 0) {
            state.readPoints.push({ t: tReadEndMs / 1000, speed: (dBytes / MIB) / dtSec });
          }
        }

        readStats = computeStats(readSamples, bytesRead, tReadEndMs);
        if (state.readPoints.length === 0 && bytesRead > 0) {
          state.readPoints.push(
            { t: 0, speed: readStats.avg },
            { t: Math.max(tReadEndMs / 1000, 0.01), speed: readStats.avg }
          );
        }
        updateProgress(100, 'progressReadDone', {}, bytesRead, tReadEndMs);
        updateReadKPI(readStats);
        drawChart();
      }
    } catch (err) {
      runError = err;
    } finally {
      if (writable) {
        try { await writable.abort(); } catch { /* ignore */ }
      }
      if (reader) {
        try { await reader.cancel(); } catch { /* ignore */ }
      }

      // PHASE 4: Safe cleanup of bench_tmp.bin
      let cleanupResult = { ok: true };
      if (fileCreated) {
        setPhase('cleanup', { skipRead: !includeRead });
        updateProgress(100, 'progressCleanup', { file: TEMP_FILENAME }, bytesWritten, 0);
        cleanupResult = await cleanupTempFile(state.dirHandle);
      }

      state.isRunning = false;
      setControlsDisabled(false);

      if (runError) {
        const isAbort = runError.name === 'AbortError' || state.cancelRequested;
        if (isAbort) {
          setPhase('cancelled', { skipRead: !includeRead });
          updateProgress(0, 'progressCancelled', {}, bytesWritten, 0);
          if (cleanupResult.ok) {
            showStatus('statusCancelledClean', 'warning', { file: TEMP_FILENAME });
          } else {
            showStatus('statusCancelledDirty', 'error', {
              file: TEMP_FILENAME,
              folder: state.dirHandle ? state.dirHandle.name : ''
            });
          }
        } else {
          setPhase('error', { skipRead: !includeRead });
          const errSpec = classifyStorageError(runError);
          if (!cleanupResult.ok) {
            showStatus('statusErrorDirty', 'error', {
              error: t(errSpec.key, errSpec.params),
              file: TEMP_FILENAME,
              folder: state.dirHandle ? state.dirHandle.name : ''
            });
          } else {
            showStatus(errSpec.key, 'error', errSpec.params);
          }
        }
      } else if (writeStats) {
        setPhase('done', { skipRead: !includeRead });
        updateProgress(100, 'progressFinished', {}, bytesWritten, writeStats.totalSec * 1000);

        state.lastWriteSpeed = writeStats.sustained;
        state.lastReadSpeed = readStats ? readStats.sustained : null;
        dom.useWriteSpeedBtn.disabled = false;
        dom.useReadSpeedBtn.disabled = !readStats;

        dom.calcSpeedMbs.value = Number(writeStats.sustained.toFixed(2));
        updateCalculator();
        state.refSpeed = writeStats.sustained;
        renderReferenceTable(state.refSpeed);

        saveHistoryEntry({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: new Date().toISOString(),
          label: userLabel || state.dirHandle.name,
          folderName: state.dirHandle.name,
          chunkSizeMB,
          modeType: mode.type,
          modeAmount: mode.amount,
          bytesWrittenMB: Number((bytesWritten / MIB).toFixed(1)),
          writeAvg: Number(writeStats.avg.toFixed(2)),
          writeSustained: Number(writeStats.sustained.toFixed(2)),
          readAvg: readStats ? Number(readStats.avg.toFixed(2)) : null,
          readSustained: readStats ? Number(readStats.sustained.toFixed(2)) : null,
          gbPerHour: Number(calcGbPerHour(writeStats.sustained).toFixed(1))
        });

        if (!cleanupResult.ok) {
          showStatus('statusDoneDirty', 'warning', {
            file: TEMP_FILENAME,
            folder: state.dirHandle.name
          });
        } else {
          showStatus('statusDoneClean', 'success', { file: TEMP_FILENAME });
        }
      }
    }
  }

  function classifyStorageError(err) {
    const name = err?.name || '';
    const msg = (err?.message || '').toLowerCase();

    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return { key: 'errNotAllowed', params: {} };
    }
    if (name === 'QuotaExceededError' || msg.includes('space') || msg.includes('quota') || msg.includes('disk full')) {
      return { key: 'errQuota', params: {} };
    }
    if (name === 'NoModificationAllowedError' || name === 'InvalidStateError' || msg.includes('locked') || msg.includes('busy')) {
      return { key: 'errLocked', params: { file: TEMP_FILENAME } };
    }
    if (name === 'NotFoundError') {
      return { key: 'errNotFound', params: {} };
    }
    return { key: 'errGeneric', params: { error: err?.message || String(err) } };
  }

  // --- Copy time calculator ---
  function updateCalculator() {
    const sizeGb = parseFloat(dom.calcSizeGb.value);
    const speedMbs = parseFloat(dom.calcSpeedMbs.value);

    if (!Number.isFinite(sizeGb) || sizeGb <= 0) {
      dom.calcTargetLabel.textContent = '—';
      dom.calcEtaOutput.textContent = t('calcInvalidSize');
      return;
    }

    dom.calcTargetLabel.textContent = sizeGb >= 1024 && sizeGb % 1024 === 0
      ? `${sizeGb / 1024} TB`
      : `${sizeGb} GB`;

    if (!Number.isFinite(speedMbs) || speedMbs <= 0) {
      dom.calcEtaOutput.textContent = t('calcInvalidSpeed');
      dom.calcRateMin.textContent = '—';
      dom.calcRateHour.textContent = '—';
      return;
    }

    const totalMB = sizeGb * 1024;
    const seconds = totalMB / speedMbs;
    dom.calcEtaOutput.textContent = formatDuration(seconds);
    dom.calcRateMin.textContent = `${calcGbPerMin(speedMbs).toFixed(2)} GB/min`;
    dom.calcRateHour.textContent = `${calcGbPerHour(speedMbs).toFixed(1)} GB/h`;
  }

  // --- Quick interface reference table ---
  function logPercent(val) {
    const clamped = Math.max(10, Math.min(6000, val));
    const pct = ((Math.log10(clamped) - REF_LOG_MIN) / (REF_LOG_MAX - REF_LOG_MIN)) * 100;
    return Math.max(0, Math.min(100, pct));
  }

  function renderReferenceTable(measuredSpeed = null) {
    dom.referenceList.innerHTML = '';
    let matchedName = null;

    REFERENCE_TIERS.forEach((tier) => {
      const tierName = t(tier.nameKey);
      const tierNote = t(tier.noteKey);
      const leftPct = logPercent(tier.min);
      const rightPct = logPercent(tier.max);
      const widthPct = Math.max(4, rightPct - leftPct);

      const isMatch = measuredSpeed !== null &&
        Number.isFinite(measuredSpeed) &&
        measuredSpeed >= tier.min * 0.85 &&
        measuredSpeed <= tier.max * 1.15;

      if (isMatch && !matchedName) {
        matchedName = tierName;
      }

      const row = document.createElement('div');
      row.className = `ref-row${isMatch ? ' is-match' : ''}`;

      const markerTitle = measuredSpeed !== null
        ? escapeHtml(t('refMarkerTitle', { speed: formatSpeed(measuredSpeed) }))
        : '';
      const markerHtml = measuredSpeed !== null && Number.isFinite(measuredSpeed)
        ? `<div class="ref-marker" style="left: ${logPercent(measuredSpeed).toFixed(1)}%;" title="${markerTitle}"></div>`
        : '';

      row.innerHTML = `
        <div class="ref-name">
          ${escapeHtml(tierName)}
          <span class="ref-note">${escapeHtml(tierNote)}</span>
        </div>
        <div class="ref-bar-track">
          <div class="ref-bar-range" style="left: ${leftPct.toFixed(1)}%; width: ${widthPct.toFixed(1)}%;"></div>
          ${markerHtml}
        </div>
        <div class="ref-range-text">${tier.min}–${tier.max} MB/s</div>
      `;
      dom.referenceList.appendChild(row);
    });

    if (measuredSpeed === null || !Number.isFinite(measuredSpeed)) {
      dom.refMatchBadge.textContent = t('refBadgeNone');
      dom.refMatchBadge.className = 'badge badge-muted';
    } else if (matchedName) {
      dom.refMatchBadge.textContent = t('refBadgeMatch', { name: matchedName });
      dom.refMatchBadge.className = 'badge badge-accent';
    } else if (measuredSpeed < 20) {
      dom.refMatchBadge.textContent = t('refBadgeBelowUsb2');
      dom.refMatchBadge.className = 'badge badge-warning';
    } else {
      dom.refMatchBadge.textContent = `${formatSpeed(measuredSpeed)} MB/s`;
      dom.refMatchBadge.className = 'badge badge-success';
    }
  }

  // --- History in localStorage (with validation) ---
  function sanitizeHistoryEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;

    const writeSustained = Number(raw.writeSustained);
    if (!Number.isFinite(writeSustained) || writeSustained <= 0) return null;

    const writeAvgNum = Number(raw.writeAvg);
    const writeAvg = Number.isFinite(writeAvgNum) && writeAvgNum > 0 ? writeAvgNum : writeSustained;

    let readSustained = null;
    if (raw.readSustained !== null && raw.readSustained !== undefined && raw.readSustained !== '') {
      const rNum = Number(raw.readSustained);
      if (Number.isFinite(rNum) && rNum >= 0) readSustained = rNum;
    }

    let readAvg = null;
    if (raw.readAvg !== null && raw.readAvg !== undefined && raw.readAvg !== '') {
      const rAvgNum = Number(raw.readAvg);
      if (Number.isFinite(rAvgNum) && rAvgNum >= 0) readAvg = rAvgNum;
    }

    const chunkNum = Number(raw.chunkSizeMB);
    const chunkSizeMB = Number.isFinite(chunkNum) && chunkNum > 0 ? chunkNum : 16;

    const writtenNum = Number(raw.bytesWrittenMB);
    const bytesWrittenMB = Number.isFinite(writtenNum) && writtenNum >= 0 ? writtenNum : 0;

    const gbHourNum = Number(raw.gbPerHour);
    const gbPerHour = Number.isFinite(gbHourNum) && gbHourNum > 0
      ? Number(gbHourNum.toFixed(1))
      : Number(calcGbPerHour(writeSustained).toFixed(1));

    const modeType = raw.modeType === 'size' || raw.modeType === 'time' ? raw.modeType : null;
    const modeAmountNum = Number(raw.modeAmount);
    const modeAmount = modeType && Number.isFinite(modeAmountNum) && modeAmountNum > 0 ? modeAmountNum : null;

    return {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: typeof raw.timestamp === 'string' && raw.timestamp ? raw.timestamp : new Date().toISOString(),
      label: typeof raw.label === 'string' ? raw.label : '',
      folderName: typeof raw.folderName === 'string' ? raw.folderName : '',
      chunkSizeMB,
      modeType,
      modeAmount,
      modeLabel: typeof raw.modeLabel === 'string' ? raw.modeLabel : '',
      bytesWrittenMB,
      writeAvg,
      writeSustained,
      readAvg,
      readSustained,
      gbPerHour
    };
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(sanitizeHistoryEntry).filter(Boolean).slice(0, MAX_HISTORY_ITEMS);
    } catch {
      return [];
    }
  }

  function persistHistory() {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(state.history));
    } catch {
      // Ignore if localStorage is full or restricted
    }
  }

  function saveHistoryEntry(entry) {
    const clean = sanitizeHistoryEntry(entry);
    if (!clean) return;
    state.history.unshift(clean);
    if (state.history.length > MAX_HISTORY_ITEMS) {
      state.history = state.history.slice(0, MAX_HISTORY_ITEMS);
    }
    persistHistory();
    renderHistory();
  }

  function deleteHistoryEntry(id) {
    state.history = state.history.filter((item) => item.id !== id);
    persistHistory();
    renderHistory();
  }

  function clearHistory() {
    if (state.history.length === 0) return;
    if (!window.confirm(t('confirmClearHistory'))) {
      return;
    }
    state.history = [];
    persistHistory();
    renderHistory();
  }

  function renderHistory() {
    const items = state.history;
    dom.clearHistoryBtn.disabled = items.length === 0;

    if (items.length === 0) {
      dom.historyEmpty.classList.remove('hidden');
      dom.historyTableWrap.classList.add('hidden');
      dom.historyTableBody.innerHTML = '';
      return;
    }

    dom.historyEmpty.classList.add('hidden');
    dom.historyTableWrap.classList.remove('hidden');

    const maxWrite = Math.max(1, ...items.map((i) => i.writeSustained || 0));
    const maxRead = Math.max(1, ...items.map((i) => i.readSustained || 0));

    dom.historyTableBody.innerHTML = items.map((item) => {
      const writePct = Math.min(100, ((item.writeSustained || 0) / maxWrite) * 100);
      const readPct = item.readSustained !== null ? Math.min(100, (item.readSustained / maxRead) * 100) : 0;
      const showSubFolder = item.label && item.folderName && item.label !== item.folderName;
      const folderSub = showSubFolder ? t('historyFolderPrefix', { name: item.folderName }) : '';
      const modeDisplay = formatModeLocalized(item.modeType, item.modeAmount, item.modeLabel);
      const blockDisplay = t('historyBlockLabel', { size: item.chunkSizeMB });

      return `
        <tr>
          <td>${escapeHtml(formatDate(item.timestamp))}</td>
          <td>
            <span class="history-label-main">${escapeHtml(item.label || item.folderName || '—')}</span>
            <span class="history-label-sub">${escapeHtml(folderSub)}${escapeHtml(String(item.bytesWrittenMB))} MB</span>
          </td>
          <td>
            <span class="history-label-main">${escapeHtml(modeDisplay)}</span>
            <span class="history-label-sub">${escapeHtml(blockDisplay)}</span>
          </td>
          <td class="num">
            <div class="speed-cell">
              <strong>${escapeHtml(formatSpeed(item.writeSustained))}</strong>
              <div class="speed-mini-bar"><div class="speed-mini-fill fill-write" style="width:${writePct.toFixed(1)}%"></div></div>
            </div>
          </td>
          <td class="num">
            ${item.readSustained !== null
              ? `<div class="speed-cell">
                  <strong>${escapeHtml(formatSpeed(item.readSustained))}</strong>
                  <div class="speed-mini-bar"><div class="speed-mini-fill fill-read" style="width:${readPct.toFixed(1)}%"></div></div>
                </div>`
              : '<span class="muted">—</span>'}
          </td>
          <td class="num"><strong>${escapeHtml(String(item.gbPerHour))}</strong></td>
          <td class="actions-col">
            <div class="row-actions">
              <button type="button" class="btn btn-ghost btn-sm" data-action="calc" data-speed="${escapeHtml(String(item.writeSustained))}" title="${escapeHtml(t('actionCalcTitle'))}">${escapeHtml(t('actionCalc'))}</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="delete" data-id="${escapeHtml(item.id)}" title="${escapeHtml(t('actionDeleteTitle'))}">${escapeHtml(t('actionDelete'))}</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // --- Initialization & event listeners ---
  function init() {
    // 1. Compatibility check
    if (!state.isSupported) {
      dom.unsupportedBanner.classList.remove('hidden');
      dom.pickFolderBtn.disabled = true;
      dom.startBtn.disabled = true;
      dom.chunkSizeSelect.disabled = true;
      dom.modeSelect.disabled = true;
      dom.runLabelInput.disabled = true;
      dom.includeReadCheckbox.disabled = true;
    }

    // 2. Language selector
    if (dom.langSelect) {
      dom.langSelect.addEventListener('change', () => {
        applyLanguage(dom.langSelect.value, true);
      });
    }

    // 3. Release cached buffer when chunk size changes while idle
    dom.chunkSizeSelect.addEventListener('change', () => {
      const selectedMB = Number(dom.chunkSizeSelect.value) || 16;
      if (!state.isRunning && state.cachedBufferMB && state.cachedBufferMB !== selectedMB) {
        releaseCachedBuffer();
      }
    });

    // 4. Primary control events
    dom.pickFolderBtn.addEventListener('click', handlePickFolder);
    dom.startBtn.addEventListener('click', runBenchmark);
    dom.cancelBtn.addEventListener('click', () => {
      if (state.isRunning) {
        state.cancelRequested = true;
        dom.cancelBtn.disabled = true;
        showStatus('statusStopping', 'warning');
      }
    });

    // 5. Calculator events
    dom.calcSizeGb.addEventListener('input', updateCalculator);
    dom.calcSpeedMbs.addEventListener('input', updateCalculator);
    dom.sizePresetChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        dom.calcSizeGb.value = chip.dataset.gb;
        updateCalculator();
      });
    });
    dom.useWriteSpeedBtn.addEventListener('click', () => {
      if (state.lastWriteSpeed) {
        dom.calcSpeedMbs.value = Number(state.lastWriteSpeed.toFixed(2));
        updateCalculator();
      }
    });
    dom.useReadSpeedBtn.addEventListener('click', () => {
      if (state.lastReadSpeed) {
        dom.calcSpeedMbs.value = Number(state.lastReadSpeed.toFixed(2));
        updateCalculator();
      }
    });

    // 6. History events
    dom.clearHistoryBtn.addEventListener('click', clearHistory);
    dom.historyTableBody.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'delete') {
        deleteHistoryEntry(btn.dataset.id);
      } else if (action === 'calc') {
        const rawSpeed = btn.getAttribute('data-speed');
        const speed = Number(rawSpeed);
        if (Number.isFinite(speed) && speed > 0) {
          dom.calcSpeedMbs.value = Number(speed.toFixed(2));
          updateCalculator();
          state.refSpeed = speed;
          renderReferenceTable(speed);
          dom.calcSizeGb.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    });

    // 7. Load history and apply initial language (English by default, or saved preference)
    state.history = loadHistory();
    const initialLang = loadSavedLanguage();
    applyLanguage(initialLang, false);

    // 8. Responsive chart redraw
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => drawChart());
      ro.observe(dom.speedChart.parentElement);
    } else {
      window.addEventListener('resize', drawChart);
    }
  }

  init();
})();
