import fs from 'node:fs/promises';

function statMatches(a, b) {
  return (
    a !== null &&
    b !== null &&
    a.mtimeMs === b.mtimeMs &&
    a.ctimeMs === b.ctimeMs &&
    a.size === b.size &&
    a.ino === b.ino
  );
}

function statSignature(stats) {
  return {
    mtimeMs: stats.mtimeMs,
    ctimeMs: stats.ctimeMs,
    size: stats.size,
    ino: stats.ino,
  };
}

export function createStatValidatedCache(fsPromises = fs) {
  const entries = new Map();

  async function get(filePath, transform = (raw) => raw) {
    let entry = entries.get(filePath);
    if (!entry) {
      entry = {
        hasValue: false,
        version: null,
        value: undefined,
        inFlight: null,
        inFlightVersion: null,
      };
      entries.set(filePath, entry);
    }

    while (true) {
      const stats = statSignature(await fsPromises.stat(filePath));

      if (entry.hasValue && statMatches(entry.version, stats)) {
        return entry.value;
      }

      if (entry.inFlight) {
        if (statMatches(entry.inFlightVersion, stats)) {
          return entry.inFlight;
        }
        try {
          await entry.inFlight;
        } catch {
          // Ignore errors from the superseded load and re-stat on next iteration.
        }
        continue;
      }

      const loadPromise = (async () => {
        const raw = await fsPromises.readFile(filePath, 'utf8');
        const value = transform(raw);
        entry.value = value;
        entry.version = stats;
        entry.hasValue = true;
        return value;
      })();

      entry.inFlight = loadPromise;
      entry.inFlightVersion = stats;

      try {
        return await loadPromise;
      } finally {
        if (entry.inFlight === loadPromise) {
          entry.inFlight = null;
          entry.inFlightVersion = null;
        }
      }
    }
  }

  function clear() {
    entries.clear();
  }

  return { get, clear };
}
