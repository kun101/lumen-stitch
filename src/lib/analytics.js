export function trackEvent(name, props = {}) {
  if (typeof window === 'undefined') return;
  if (window.pulse && typeof window.pulse.track === 'function') {
    window.pulse.track(name, props);
    return;
  }
  window.pulseQueue = window.pulseQueue || [];
  window.pulseQueue.push([name, props]);
}
