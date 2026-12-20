let initialized = false;

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'init') {
    if (initialized) return;
    initialized = true;

    self.window = {
      navigator: {
        userAgent: data.userAgent || '',
        language: data.language || '',
        sendBeacon(endpoint, body) {
          self.postMessage({ type: 'collect', endpoint, body });
          return true;
        },
      },
      screen: {
        width: data.screen ? data.screen.width : 0,
        height: data.screen ? data.screen.height : 0,
      },
      location: {
        pathname: data.pathname || '/',
        search: data.search || '',
      },
      history: {
        pushState() {},
      },
      addEventListener() {},
      fetch: typeof self.fetch === 'function' ? self.fetch.bind(self) : undefined,
      pulseQueue: [],
    };

    self.document = {
      referrer: data.referrer || '',
    };

    try {
      self.importScripts(data.scriptUrl);
      if (self.window.pulse && typeof self.window.pulse.track === 'function') {
        self.postMessage({
          type: 'ready',
          version: self.window.pulse.version || '3.2.1',
        });
      } else {
        self.postMessage({
          type: 'error',
          message: 'Pulse Analytics SDK did not initialize',
        });
      }
    } catch (err) {
      self.postMessage({
        type: 'error',
        message: err && err.message ? err.message : String(err),
      });
    }
    return;
  }

  if (data.type === 'track') {
    if (!self.window || !self.window.pulse || typeof self.window.pulse.track !== 'function') {
      return;
    }
    self.window.location.pathname = data.pathname || '/';
    self.window.location.search = data.search || '';
    self.window.pulse.track(data.name, data.props);
  }
});
