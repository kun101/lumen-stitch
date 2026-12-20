const ANALYTICS_SRC = '/vendor/analytics.js';
const CHAT_WIDGET_SRC = '/vendor/chat-widget.js';
const COLLECT_ENDPOINT = '/api/collect';

const CHAT_FACADE_CSS = [
  '#chatterly-launcher{position:fixed;right:24px;bottom:24px;z-index:2147483000;width:60px;height:60px;border-radius:50%;border:0;',
  'background:#1d1b18;color:#fff;box-shadow:0 10px 30px rgba(0,0,0,.25);cursor:pointer;display:flex;align-items:center;justify-content:center}',
  '#chatterly-launcher:hover{transform:scale(1.05)}',
  '#chatterly-launcher svg{width:28px;height:28px}',
].join('');

const CHAT_LAUNCHER_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';

let initialized = false;
let analyticsReady = false;
let analyticsFallbackTriggered = false;
let historyPatched = false;
let chatLoading = false;
let chatFacadeButton = null;
let chatFacadeStyle = null;

function injectScript(src, { onLoad, onError } = {}) {
  if (typeof document === 'undefined') return;

  const existing = document.querySelector(`script[src="${src}"]`);
  if (existing) {
    if (onLoad) onLoad();
    return;
  }

  const script = document.createElement('script');
  script.src = src;
  script.async = true;

  let settled = false;
  script.addEventListener(
    'load',
    () => {
      if (settled) return;
      settled = true;
      if (onLoad) onLoad();
    },
    { once: true },
  );
  script.addEventListener(
    'error',
    () => {
      if (settled) return;
      settled = true;
      script.remove();
      if (onError) onError();
    },
    { once: true },
  );

  (document.body || document.head || document.documentElement).appendChild(script);
}

function relayCollect(endpoint, body) {
  const url = endpoint || COLLECT_ENDPOINT;
  try {
    if (navigator.sendBeacon && navigator.sendBeacon(url, body)) return;
  } catch {
    // fall through to fetch
  }
  try {
    window.fetch(url, {
      method: 'POST',
      body,
      keepalive: true,
      headers: { 'Content-Type': 'text/plain' },
    });
  } catch {
    // analytics must never break the page
  }
}

function installAnalyticsBridge(worker, version) {
  if (window.pulse && window.pulse.__loaded) return;

  function track(name, props) {
    const payload = {
      type: 'track',
      name,
      props: props || {},
      pathname: window.location.pathname,
      search: window.location.search,
    };
    try {
      worker.postMessage(payload);
    } catch {
      try {
        worker.postMessage({
          ...payload,
          props: JSON.parse(JSON.stringify(props || {})),
        });
      } catch {
        // analytics must never break the page
      }
    }
  }

  if (!historyPatched) {
    historyPatched = true;
    const pushState = window.history.pushState;
    window.history.pushState = function (...args) {
      const result = pushState.apply(this, args);
      track('page_view');
      return result;
    };
    window.addEventListener('popstate', () => {
      track('page_view');
    });
  }

  const queued = Array.isArray(window.pulseQueue) ? window.pulseQueue.slice() : [];
  window.pulse = { __loaded: true, version: version || '3.2.1', track };
  window.pulseQueue = {
    push(args) {
      if (Array.isArray(args)) {
        track(args[0], args[1]);
      }
      return 0;
    },
  };

  for (let i = 0; i < queued.length; i += 1) {
    const entry = queued[i];
    if (Array.isArray(entry)) {
      track(entry[0], entry[1]);
    }
  }
}

function initAnalyticsWorker() {
  if (window.pulse && window.pulse.__loaded) return;

  let worker = null;

  const fallbackToMainThread = () => {
    if (analyticsReady || analyticsFallbackTriggered) return;
    analyticsFallbackTriggered = true;
    if (worker) {
      try {
        worker.terminate();
      } catch {
        // ignore termination errors
      }
      worker = null;
    }
    injectScript(ANALYTICS_SRC);
  };

  if (typeof window.Worker !== 'function') {
    fallbackToMainThread();
    return;
  }

  try {
    worker = new Worker(new URL('./analyticsWorker.js', import.meta.url));
  } catch {
    fallbackToMainThread();
    return;
  }

  worker.addEventListener('error', () => {
    fallbackToMainThread();
  });

  worker.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'collect') {
      relayCollect(data.endpoint, data.body);
      return;
    }

    if (data.type === 'ready') {
      analyticsReady = true;
      installAnalyticsBridge(worker, data.version);
      return;
    }

    if (data.type === 'error') {
      fallbackToMainThread();
    }
  });

  const scriptUrl = new URL(ANALYTICS_SRC, window.location.origin).href;
  worker.postMessage({
    type: 'init',
    scriptUrl,
    userAgent: navigator.userAgent,
    language: navigator.language,
    screen: {
      width: window.screen ? window.screen.width : 0,
      height: window.screen ? window.screen.height : 0,
    },
    pathname: window.location.pathname,
    search: window.location.search,
    referrer: document.referrer || '',
  });
}

function removeChatFacade() {
  if (chatFacadeButton) {
    chatFacadeButton.remove();
    chatFacadeButton = null;
  }
  if (chatFacadeStyle) {
    chatFacadeStyle.remove();
    chatFacadeStyle = null;
  }
}

function loadChatWidget(shouldOpen) {
  if (window.Chatterly && window.Chatterly.__loaded) {
    if (shouldOpen && typeof window.Chatterly.open === 'function') {
      window.Chatterly.open();
    }
    return;
  }

  if (chatLoading) return;
  chatLoading = true;

  if (chatFacadeButton) {
    chatFacadeButton.removeAttribute('data-testid');
  }

  injectScript(CHAT_WIDGET_SRC, {
    onLoad() {
      chatLoading = false;
      removeChatFacade();
      if (
        shouldOpen &&
        window.Chatterly &&
        window.Chatterly.__loaded &&
        typeof window.Chatterly.open === 'function'
      ) {
        window.Chatterly.open();
      }
    },
    onError() {
      chatLoading = false;
      if (chatFacadeButton) {
        chatFacadeButton.setAttribute('data-testid', 'chat-launcher');
      }
    },
  });
}

function mountChatFacade() {
  if ((window.Chatterly && window.Chatterly.__loaded) || document.getElementById('chatterly-launcher')) {
    return;
  }

  const style = document.createElement('style');
  style.setAttribute('data-chatterly-facade', 'true');
  style.textContent = CHAT_FACADE_CSS;
  document.head.appendChild(style);
  chatFacadeStyle = style;

  const button = document.createElement('button');
  button.id = 'chatterly-launcher';
  button.type = 'button';
  button.setAttribute('aria-label', 'Open chat');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('data-testid', 'chat-launcher');
  button.innerHTML = CHAT_LAUNCHER_ICON;
  button.addEventListener('click', () => {
    loadChatWidget(true);
  });
  document.body.appendChild(button);
  chatFacadeButton = button;

  if (!window.Chatterly) {
    window.Chatterly = {
      open: () => loadChatWidget(true),
      close: () => {},
      toggle: () => loadChatWidget(true),
    };
  }
}

const POST_LOAD_DELAY_MS = 500;
const IDLE_TIMEOUT_MS = 1000;

function scheduleIdle(callback, timeout = IDLE_TIMEOUT_MS) {
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => callback(), { timeout });
  } else {
    window.setTimeout(callback, 0);
  }
}

function bootstrapVendors() {
  initAnalyticsWorker();
  mountChatFacade();
}

function scheduleVendors() {
  window.setTimeout(() => {
    scheduleIdle(bootstrapVendors);
  }, POST_LOAD_DELAY_MS);
}

export function initVendorScripts() {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  initialized = true;

  if (document.readyState === 'complete') {
    scheduleVendors();
  } else {
    window.addEventListener('load', scheduleVendors, { once: true });
  }
}
