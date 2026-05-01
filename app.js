/**
 * CurrencyX – app.js
 * Real-time currency converter using ExchangeRate-API (free, no key needed)
 * ─────────────────────────────────────────────────────────────────────────
 * Architecture:
 *  1. CURRENCY_DATA  – static list of 40 major currencies with flags/symbols
 *  2. State object   – single source of truth for UI state
 *  3. API layer      – fetchRates() with cache (5-min TTL) & fallback
 *  4. UI helpers     – updateResult(), showError(), showSkeleton(), toast()
 *  5. Event wiring   – DOMContentLoaded sets up all listeners
 */

'use strict';

/* ══════════════════════════════════════════════════════════
   1. CURRENCY DATA
   ══════════════════════════════════════════════════════════ */

/** Major world currencies: code → { name, flag emoji, symbol } */
const CURRENCY_DATA = {
  USD: { name: 'US Dollar',          flag: '🇺🇸', symbol: '$'  },
  EUR: { name: 'Euro',               flag: '🇪🇺', symbol: '€'  },
  GBP: { name: 'British Pound',      flag: '🇬🇧', symbol: '£'  },
  JPY: { name: 'Japanese Yen',       flag: '🇯🇵', symbol: '¥'  },
  INR: { name: 'Indian Rupee',       flag: '🇮🇳', symbol: '₹'  },
  AUD: { name: 'Australian Dollar',  flag: '🇦🇺', symbol: 'A$' },
  CAD: { name: 'Canadian Dollar',    flag: '🇨🇦', symbol: 'C$' },
  CHF: { name: 'Swiss Franc',        flag: '🇨🇭', symbol: 'Fr' },
  CNY: { name: 'Chinese Yuan',       flag: '🇨🇳', symbol: '¥'  },
  SGD: { name: 'Singapore Dollar',   flag: '🇸🇬', symbol: 'S$' },
  AED: { name: 'UAE Dirham',         flag: '🇦🇪', symbol: 'د.إ'},
  SAR: { name: 'Saudi Riyal',        flag: '🇸🇦', symbol: '﷼'  },
  MYR: { name: 'Malaysian Ringgit',  flag: '🇲🇾', symbol: 'RM' },
  HKD: { name: 'Hong Kong Dollar',   flag: '🇭🇰', symbol: 'HK$'},
  NZD: { name: 'New Zealand Dollar', flag: '🇳🇿', symbol: 'NZ$'},
  KRW: { name: 'South Korean Won',   flag: '🇰🇷', symbol: '₩'  },
  THB: { name: 'Thai Baht',          flag: '🇹🇭', symbol: '฿'  },
  IDR: { name: 'Indonesian Rupiah',  flag: '🇮🇩', symbol: 'Rp' },
  PHP: { name: 'Philippine Peso',    flag: '🇵🇭', symbol: '₱'  },
  MXN: { name: 'Mexican Peso',       flag: '🇲🇽', symbol: '$'  },
  BRL: { name: 'Brazilian Real',     flag: '🇧🇷', symbol: 'R$' },
  ZAR: { name: 'South African Rand', flag: '🇿🇦', symbol: 'R'  },
  SEK: { name: 'Swedish Krona',      flag: '🇸🇪', symbol: 'kr' },
  NOK: { name: 'Norwegian Krone',    flag: '🇳🇴', symbol: 'kr' },
  DKK: { name: 'Danish Krone',       flag: '🇩🇰', symbol: 'kr' },
  PLN: { name: 'Polish Złoty',       flag: '🇵🇱', symbol: 'zł' },
  CZK: { name: 'Czech Koruna',       flag: '🇨🇿', symbol: 'Kč' },
  HUF: { name: 'Hungarian Forint',   flag: '🇭🇺', symbol: 'Ft' },
  RUB: { name: 'Russian Ruble',      flag: '🇷🇺', symbol: '₽'  },
  TRY: { name: 'Turkish Lira',       flag: '🇹🇷', symbol: '₺'  },
  PKR: { name: 'Pakistani Rupee',    flag: '🇵🇰', symbol: '₨'  },
  BDT: { name: 'Bangladeshi Taka',   flag: '🇧🇩', symbol: '৳'  },
  NGN: { name: 'Nigerian Naira',     flag: '🇳🇬', symbol: '₦'  },
  EGP: { name: 'Egyptian Pound',     flag: '🇪🇬', symbol: 'E£' },
  QAR: { name: 'Qatari Riyal',       flag: '🇶🇦', symbol: 'QR' },
  KWD: { name: 'Kuwaiti Dinar',      flag: '🇰🇼', symbol: 'KD' },
  LKR: { name: 'Sri Lankan Rupee',   flag: '🇱🇰', symbol: 'Rs' },
  NPR: { name: 'Nepalese Rupee',     flag: '🇳🇵', symbol: 'Rs' },
  VND: { name: 'Vietnamese Dong',    flag: '🇻🇳', symbol: '₫'  },
  TWD: { name: 'Taiwan Dollar',      flag: '🇹🇼', symbol: 'NT$'},
};

/** Popular pairs to show in the Quick-Convert strip */
const QUICK_PAIRS = [
  ['USD','EUR'], ['USD','GBP'], ['USD','INR'],
  ['EUR','GBP'], ['GBP','INR'], ['USD','JPY'],
];

/* ══════════════════════════════════════════════════════════
   2. APP STATE
   ══════════════════════════════════════════════════════════ */

const state = {
  from:        'USD',
  to:          'INR',
  amount:      1,
  rates:       null,   // { [currencyCode]: number } relative to base
  base:        null,   // base currency of cached rates (always 'USD' here)
  fetchedAt:   null,   // timestamp of last successful fetch
  loading:     false,
  error:       null,
};

/** Cache TTL in milliseconds (5 minutes) */
const CACHE_TTL_MS = 5 * 60 * 1000;

/* ══════════════════════════════════════════════════════════
   3. API LAYER
   ══════════════════════════════════════════════════════════ */

/**
 * Free API – no key required.
 * Uses open.er-api.com which returns rates relative to the given base.
 * Falls back to a second mirror if the first fails.
 */
const API_URLS = [
  base => `https://open.er-api.com/v6/latest/${base}`,
  base => `https://api.exchangerate-api.com/v4/latest/${base}`,
];

/**
 * Fetch live exchange rates for the given base currency.
 * Results are cached in `state` for CACHE_TTL_MS.
 * @param {string} base - ISO 4217 currency code (e.g. "USD")
 * @returns {Promise<Object>} - rates map
 */
async function fetchRates(base = 'USD') {
  // Re-use cache if still fresh and base matches
  const now = Date.now();
  if (
    state.rates &&
    state.base === base &&
    state.fetchedAt &&
    now - state.fetchedAt < CACHE_TTL_MS
  ) {
    return state.rates;
  }

  let lastErr;
  for (const urlFn of API_URLS) {
    try {
      const res = await fetch(urlFn(base), { mode: 'cors' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      // Both APIs return { rates: { ... } }
      const rates = data.rates || data.conversion_rates;
      if (!rates) throw new Error('Unexpected API response structure');

      // Update cache
      state.rates     = rates;
      state.base      = base;
      state.fetchedAt = now;
      return rates;

    } catch (err) {
      lastErr = err;
      console.warn(`API mirror failed: ${urlFn(base)}`, err);
    }
  }

  throw lastErr || new Error('All API mirrors failed');
}

/**
 * Convert `amount` from `fromCode` to `toCode` using cached or live rates.
 * @returns {Promise<{result: number, rate: number}>}
 */
async function convert(amount, fromCode, toCode) {
  // Always fetch rates based on the from-currency as base for accuracy
  const rates = await fetchRates(fromCode);
  const rate   = rates[toCode];
  if (!rate) throw new Error(`Rate not available for ${toCode}`);
  return { result: amount * rate, rate };
}

/* ══════════════════════════════════════════════════════════
   4. DOM REFERENCES
   ══════════════════════════════════════════════════════════ */

const $ = id => document.getElementById(id);

const els = {
  amountInput:   $('amountInput'),
  amountError:   $('amountError'),
  fromCurrency:  $('fromCurrency'),
  toCurrency:    $('toCurrency'),
  fromFlag:      $('fromFlag'),
  toFlag:        $('toFlag'),
  fromSymbol:    $('fromSymbol'),
  convertBtn:    $('convertBtn'),
  resultPanel:   $('resultPanel'),
  skeletonWrap:  $('skeletonWrap'),
  resultContent: $('resultContent'),
  resultFrom:    $('resultFrom'),
  resultTo:      $('resultTo'),
  rateText:      $('rateText'),
  updatedText:   $('updatedText'),
  errorState:    $('errorState'),
  errorMsg:      $('errorMsg'),
  retryBtn:      $('retryBtn'),
  quickStrip:    $('quickStrip'),
  quickItems:    $('quickItems'),
  swapBtn:       $('swapBtn'),
  themeToggle:   $('themeToggle'),
  themeIcon:     $('themeIcon'),
  toast:         $('toast'),
};

/* ══════════════════════════════════════════════════════════
   5. UI HELPERS
   ══════════════════════════════════════════════════════════ */

/** Populate a <select> element with currencies from CURRENCY_DATA */
function populateSelect(selectEl, selectedCode) {
  selectEl.innerHTML = '';
  Object.entries(CURRENCY_DATA).forEach(([code, info]) => {
    const opt  = document.createElement('option');
    opt.value  = code;
    opt.text   = `${code} – ${info.name}`;
    if (code === selectedCode) opt.selected = true;
    selectEl.appendChild(opt);
  });
}

/** Update flag emoji and symbol prefix */
function updateFlagAndSymbol() {
  const fromInfo = CURRENCY_DATA[state.from];
  const toInfo   = CURRENCY_DATA[state.to];
  els.fromFlag.textContent  = fromInfo?.flag   ?? '🌐';
  els.toFlag.textContent    = toInfo?.flag     ?? '🌐';
  els.fromSymbol.textContent = fromInfo?.symbol ?? state.from;
}

/** Show the loading skeleton inside the result panel */
function showSkeleton() {
  els.skeletonWrap.classList.add('active');
  els.resultContent.classList.remove('active');
  els.errorState.classList.remove('active');
}

/** Show a successful conversion result */
function showResult(amount, fromCode, toCode, result, rate) {
  els.skeletonWrap.classList.remove('active');
  els.errorState.classList.remove('active');
  els.resultContent.classList.add('active');

  // Format numbers intelligently
  const fmtFrom = formatAmount(amount);
  const fmtTo   = formatAmount(result);
  const fmtRate = rate < 0.01
    ? rate.toFixed(6)
    : rate < 1
    ? rate.toFixed(4)
    : rate.toFixed(4);

  els.resultFrom.textContent = `${fmtFrom} ${fromCode}`;
  els.resultTo.textContent   = `${fmtTo} ${toCode}`;
  els.rateText.textContent   = `Rate: 1 ${fromCode} = ${fmtRate} ${toCode}`;
  els.updatedText.textContent = `Updated: ${formatTime(state.fetchedAt)}`;
}

/** Show an error state inside the result panel */
function showError(message) {
  els.skeletonWrap.classList.remove('active');
  els.resultContent.classList.remove('active');
  els.errorState.classList.add('active');
  els.errorMsg.textContent = message;
}

/** Format a number with locale-aware thousands separators */
function formatAmount(num) {
  if (num >= 1 || num === 0) {
    return new Intl.NumberFormat('en-IN', {
      maximumFractionDigits: 2,
      minimumFractionDigits: num % 1 !== 0 ? 2 : 0,
    }).format(num);
  }
  return num.toFixed(6);
}

/** Format a timestamp as "DD-MM-YYYY, HH:MM" (user preference) */
function formatTime(timestamp) {
  if (!timestamp) return 'N/A';
  const d = new Date(timestamp);
  const dd   = String(d.getDate()).padStart(2, '0');
  const mm   = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh   = String(d.getHours()).padStart(2, '0');
  const min  = String(d.getMinutes()).padStart(2, '0');
  return `${dd}-${mm}-${yyyy}, ${hh}:${min}`;
}

/** Show a brief toast notification */
let toastTimer;
function showToast(message, durationMs = 2500) {
  clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.classList.add('show');
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), durationMs);
}

/** Set the convert button into loading / normal state */
function setLoading(isLoading) {
  state.loading = isLoading;
  els.convertBtn.disabled = isLoading;
  els.convertBtn.classList.toggle('loading', isLoading);
}

/* ══════════════════════════════════════════════════════════
   6. CORE CONVERT FLOW
   ══════════════════════════════════════════════════════════ */

/** Validate the amount input. Returns parsed float or NaN. */
function parseAmount() {
  const raw = els.amountInput.value.trim();
  els.amountError.textContent = '';
  if (raw === '' || raw === null) {
    els.amountError.textContent = 'Please enter an amount.';
    return NaN;
  }
  const val = parseFloat(raw);
  if (isNaN(val)) {
    els.amountError.textContent = 'Enter a valid number.';
    return NaN;
  }
  if (val < 0) {
    els.amountError.textContent = 'Amount must be positive.';
    return NaN;
  }
  return val;
}

/** Main conversion handler */
async function handleConvert() {
  const amount = parseAmount();
  if (isNaN(amount)) return;

  state.amount = amount;
  state.from   = els.fromCurrency.value;
  state.to     = els.toCurrency.value;

  if (state.from === state.to) {
    showResult(amount, state.from, state.to, amount, 1);
    return;
  }

  setLoading(true);
  showSkeleton();

  try {
    const { result, rate } = await convert(amount, state.from, state.to);
    showResult(amount, state.from, state.to, result, rate);
    buildQuickStrip();          // refresh popular rates in background
  } catch (err) {
    console.error('Conversion error:', err);
    const msg = !navigator.onLine
      ? 'No internet connection. Please check your network.'
      : `Failed to fetch rates. ${err.message ?? 'Please try again.'}`;
    showError(msg);
  } finally {
    setLoading(false);
  }
}

/* ══════════════════════════════════════════════════════════
   7. QUICK-CONVERT STRIP
   ══════════════════════════════════════════════════════════ */

/** Build the popular-pairs strip using cached rates (if available) */
async function buildQuickStrip() {
  els.quickStrip.classList.remove('active');
  els.quickItems.innerHTML = '';

  try {
    // Use already-cached USD rates if available, else fetch quietly
    const rates = await fetchRates('USD');
    const items = QUICK_PAIRS.map(([from, to]) => {
      // Convert 1 unit from → to via USD base
      let rate;
      if (from === 'USD') {
        rate = rates[to];
      } else {
        // rate(from→to) = rate(USD→to) / rate(USD→from)
        rate = rates[to] / rates[from];
      }
      return { from, to, rate };
    });

    items.forEach(({ from, to, rate }) => {
      const btn = document.createElement('button');
      btn.className = 'quick-item';
      const fmtRate = rate < 1 ? rate.toFixed(4) : rate.toFixed(2);
      btn.textContent = `${from} → ${to}: ${fmtRate}`;
      btn.title = `Click to set ${from} → ${to}`;
      btn.addEventListener('click', () => {
        els.fromCurrency.value = from;
        els.toCurrency.value   = to;
        state.from = from;
        state.to   = to;
        updateFlagAndSymbol();
        handleConvert();
        showToast(`Switched to ${from} → ${to}`);
      });
      els.quickItems.appendChild(btn);
    });

    els.quickStrip.classList.add('active');
  } catch (_) {
    // Silently fail – quick strip is non-critical
  }
}

/* ══════════════════════════════════════════════════════════
   8. DARK MODE
   ══════════════════════════════════════════════════════════ */

function applyTheme(isDark) {
  document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
  els.themeIcon.className = isDark ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
  localStorage.setItem('cx-theme', isDark ? 'dark' : 'light');
}

function toggleTheme() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  applyTheme(!isDark);
  showToast(isDark ? '☀️  Light mode' : '🌙  Dark mode');
}

/* ══════════════════════════════════════════════════════════
   9. EVENT WIRING
   ══════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {

  // ── Restore saved theme ──
  const savedTheme = localStorage.getItem('cx-theme') || 'light';
  applyTheme(savedTheme === 'dark');

  // ── Populate dropdowns ──
  populateSelect(els.fromCurrency, state.from);
  populateSelect(els.toCurrency,   state.to);
  updateFlagAndSymbol();

  // ── Convert button ──
  els.convertBtn.addEventListener('click', handleConvert);

  // ── Auto-convert on Enter key in amount field ──
  els.amountInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') handleConvert();
  });

  // ── Auto-convert when currency selects change ──
  els.fromCurrency.addEventListener('change', () => {
    state.from = els.fromCurrency.value;
    updateFlagAndSymbol();
    handleConvert();
  });
  els.toCurrency.addEventListener('change', () => {
    state.to = els.toCurrency.value;
    updateFlagAndSymbol();
    handleConvert();
  });

  // ── Swap button ──
  els.swapBtn.addEventListener('click', () => {
    const tmp = els.fromCurrency.value;
    els.fromCurrency.value = els.toCurrency.value;
    els.toCurrency.value   = tmp;
    state.from = els.fromCurrency.value;
    state.to   = els.toCurrency.value;
    updateFlagAndSymbol();
    handleConvert();
    showToast('🔄 Currencies swapped!');
  });

  // ── Dark mode toggle ──
  els.themeToggle.addEventListener('click', toggleTheme);

  // ── Retry button (inside error panel) ──
  els.retryBtn.addEventListener('click', handleConvert);

  // ── Offline / online events ──
  window.addEventListener('offline', () => showToast('⚠️  You are offline'));
  window.addEventListener('online',  () => {
    showToast('✅  Back online');
    handleConvert();   // auto-retry once reconnected
  });

  // ── Initial conversion on page load ──
  handleConvert();
});
