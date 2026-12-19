const POST_LOAD_DELAY_MS = 1500;
const IDLE_TIMEOUT_MS = 1500;
const ANALYTICS_SRC = '/vendor/analytics.js';
const CHAT_WIDGET_SRC = '/vendor/chat-widget.js';

let initialized = false;

function scheduleIdle(callback, timeout = IDLE_TIMEOUT_MS) {
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => callback(), { timeout });
  } else {
    window.setTimeout(callback, timeout);
  }
}

function injectScript(src, onComplete) {
  if (typeof document === 'undefined') return;

  const existing = document.querySelector(`script[src="${src}"]`);
  if (existing) {
    if (onComplete) onComplete();
    return;
  }

  const script = document.createElement('script');
  script.src = src;
  script.async = true;

  if (onComplete) {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      onComplete();
    };
    script.addEventListener('load', finish, { once: true });
    script.addEventListener('error', finish, { once: true });
  }

  (document.body || document.head || document.documentElement).appendChild(script);
}

function scheduleVendorScripts() {
  window.setTimeout(() => {
    scheduleIdle(() => {
      injectScript(ANALYTICS_SRC, () => {
        scheduleIdle(() => {
          injectScript(CHAT_WIDGET_SRC);
        });
      });
    });
  }, POST_LOAD_DELAY_MS);
}

export function initVendorScripts() {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  initialized = true;

  if (document.readyState === 'complete') {
    scheduleVendorScripts();
  } else {
    window.addEventListener('load', scheduleVendorScripts, { once: true });
  }
}
