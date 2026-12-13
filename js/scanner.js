// Считываем ISBN с контрольной цифрой. Камера открывается один раз.
// Если встроенный распознаватель не помогает, тот же поток читает ZXing.
import { normalizeIsbn } from './lookup.js';

const CONSTRAINTS = {
  audio: false,
  video: {
    facingMode: { ideal: 'environment' },
    width: { ideal: 1920 },
    height: { ideal: 1080 },
  },
};
const FALLBACK_MS = 3200;
let scriptLoading;

function loadZXing() {
  if (window.ZXingBrowser) return Promise.resolve(window.ZXingBrowser);
  if (!scriptLoading) scriptLoading = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/zxing-browser.min.js';
    s.onload = () => window.ZXingBrowser ? resolve(window.ZXingBrowser) : reject(new Error('Распознаватель не загрузился'));
    s.onerror = () => { s.remove(); reject(new Error('Не удалось загрузить распознаватель')); };
    document.head.appendChild(s);
  }).catch((e) => { scriptLoading = null; throw e; });
  return scriptLoading;
}

async function nativeDetector() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const supported = await window.BarcodeDetector.getSupportedFormats();
    if (!supported.includes('ean_13')) return null;
    return new window.BarcodeDetector({ formats: ['ean_13'] });
  } catch { return null; }
}

export function isbnConfirmation(maxGap = 1300) {
  let previous = '', at = 0;
  return (results, now = Date.now()) => {
    const valid = Array.from(new Set(results
      .map(value => String(value || '').trim())
      .filter(raw => /^\d{13}$/.test(raw))
      .map(normalizeIsbn)
      .filter(Boolean)));
    // Не подтверждаем посторонний код или два разных ISBN одним кадром.
    const isbn = valid.length === 1 ? valid[0] : '';
    if (!isbn) {
      if (results.length) previous = '';
      return { isbn: null, reading: false };
    }
    const match = isbn === previous && now - at <= maxGap;
    previous = isbn;
    at = now;
    return { isbn: match ? isbn : null, reading: true };
  };
}

export async function startScanner(video, onIsbn, onProgress = () => {}, { signal, deviceId, onCamera = () => {}, onError = () => {} } = {}) {
  let stopped = false, stream, controls, timer, fallbackTimer, usingFallback = false, status;
  const confirm = isbnConfirmation();
  const report = (state) => {
    if (!stopped && state !== status) { status = state; onProgress(state); }
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    signal?.removeEventListener('abort', stop);
    clearTimeout(timer);
    clearTimeout(fallbackTimer);
    try { controls?.stop(); } catch { /* camera is released below */ }
    stream?.getTracks().forEach(t => t.stop());
    if (video.srcObject === stream) video.srcObject = null;
  };
  if (signal?.aborted) return stop;
  signal?.addEventListener('abort', stop, { once: true });
  const consume = (codes) => {
    if (stopped) return;
    const r = confirm(codes);
    if (r.isbn) {
      stop();
      onIsbn(r.isbn);
    } else if (r.reading) report('reading');
    else if (codes.length) report('other');
  };

  const startFallback = async () => {
    if (stopped || usingFallback) return;
    usingFallback = true;
    clearTimeout(timer);
    clearTimeout(fallbackTimer);
    report('fallback');
    try {
      const Z = await loadZXing();
      if (stopped) return;
      const hints = new Map([[2, [Z.BarcodeFormat.EAN_13]], [3, true]]);
      const reader = new Z.BrowserMultiFormatOneDReader(hints, { delayBetweenScanSuccess: 160, delayBetweenScanAttempts: 90 });
      const handle = await reader.decodeFromVideoElement(video, (result) => {
        if (result && !stopped) consume([result.getText()]);
      });
      if (stopped) handle.stop();
      else controls = handle;
    } catch (e) {
      if (stopped) return;
      stop();
      onError(e);
    }
  };

  try {
    const constraints = deviceId
      ? { ...CONSTRAINTS, video: { ...CONSTRAINTS.video, deviceId: { exact: deviceId } } }
      : CONSTRAINTS;
    stream = await navigator.mediaDevices.getUserMedia(constraints);
    if (stopped) { stream.getTracks().forEach(t => t.stop()); return stop; }
    const track = stream.getVideoTracks()[0];
    const caps = track?.getCapabilities?.() || {};
    if (caps.focusMode?.includes?.('continuous') && track.applyConstraints) {
      // Only request it when this lens announces support; don't block decoder start.
      void track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    }
    onCamera(track);
    video.setAttribute('playsinline', '');
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    if (stopped) return stop;
    const detector = await nativeDetector();
    if (stopped) return stop;
    if (!detector) { void startFallback(); return stop; }
    fallbackTimer = setTimeout(startFallback, FALLBACK_MS);
    const loop = async () => {
      if (stopped || usingFallback) return;
      try {
        const codes = await detector.detect(video);
        if (!stopped && !usingFallback) consume(codes.map(c => c.rawValue));
      } catch { /* On persistent failures the fallback timer takes over. */ }
      if (!stopped && !usingFallback) timer = setTimeout(loop, 105);
    };
    void loop();
    return stop;
  } catch (e) {
    if (stopped) return stop;
    stop();
    throw e;
  }
}

export function cameraAvailable() {
  return typeof navigator.mediaDevices?.getUserMedia === 'function';
}
