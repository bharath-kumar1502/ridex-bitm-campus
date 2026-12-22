import { BALLARI_PLACES, haversineKm } from '../data/ballariLocations';

export const PLACE_SEARCH_DEBOUNCE_MS = 300;
const BALLARI_BIAS_LAT = 15.1394;
const BALLARI_BIAS_LON = 76.9214;
const BALLARI_BBOX = '76.75,15.00,77.10,15.30';
const SEARCH_CACHE = new Map();
const MAX_CACHE_SIZE = 100;

/**
 * Filters curated Ballari hubs and campus landmarks matching the query.
 */
export function filterLocalBallariPlaces(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];

  return BALLARI_PLACES.filter((place) => {
    const hay = `${place.name} ${place.shortName} ${place.zone} ${place.query || ''}`.toLowerCase();
    return hay.includes(q);
  }).map((place) => ({
    id: `hub-${place.shortName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name: place.name,
    subtitle: `${place.zone} · Ballari, Karnataka`,
    lat: place.coords[0],
    lng: place.coords[1],
    isLocalHub: true,
  }));
}

function normalizePhotonFeature(feature, idx) {
  const coords = feature?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const props = feature?.properties || {};
  const primaryName =
    props.name ||
    props.street ||
    props.locality ||
    props.suburb ||
    props.district ||
    props.city ||
    'Ballari Location';

  const subtitleParts = [];
  for (const part of [
    props.street && props.street !== primaryName ? props.street : null,
    props.locality && props.locality !== primaryName ? props.locality : null,
    props.suburb && props.suburb !== primaryName ? props.suburb : null,
    props.district && props.district !== primaryName ? props.district : null,
    props.city || 'Ballari',
    props.state || 'Karnataka',
  ]) {
    if (part && !subtitleParts.includes(part)) {
      subtitleParts.push(part);
    }
  }

  return {
    id: `photon-${props.osm_id || idx}-${lat.toFixed(4)}-${lng.toFixed(4)}`,
    name: String(primaryName).trim(),
    subtitle: subtitleParts.join(', ') || 'Ballari, Karnataka',
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    isLocalHub: false,
  };
}

function normalizeNominatimItem(item, idx) {
  const lat = Number(item?.lat);
  const lng = Number(item?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const displayParts = String(item?.display_name || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const name = String(item?.name || displayParts[0] || 'Ballari Location').trim();
  const subtitle = displayParts.slice(1, 4).join(', ') || 'Ballari, Karnataka';

  return {
    id: `nom-${item?.place_id || idx}-${lat.toFixed(4)}-${lng.toFixed(4)}`,
    name,
    subtitle,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    isLocalHub: false,
  };
}

function deduplicatePlaces(items) {
  const out = [];
  for (const item of items) {
    if (!item || !item.name) continue;
    const normName = item.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    const duplicate = out.some((existing) => {
      const existingName = existing.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      const sameTitle =
        existingName === normName ||
        (normName.length >= 5 && existingName.includes(normName)) ||
        (existingName.length >= 5 && normName.includes(existingName));
      const tooClose = haversineKm([existing.lat, existing.lng], [item.lat, item.lng]) < 0.12;
      return sameTitle && tooClose;
    });
    if (!duplicate) {
      out.push(item);
    }
  }
  return out.slice(0, 8);
}

async function fetchPhotonPlaces(query, signal) {
  const url = `https://photon.komoot.io/api?q=${encodeURIComponent(
    query
  )}&lat=${BALLARI_BIAS_LAT}&lon=${BALLARI_BIAS_LON}&limit=6&bbox=${BALLARI_BBOX}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!res.ok) throw new Error('Photon API unavailable');
  const data = await res.json();
  const features = Array.isArray(data?.features) ? data.features : [];
  return features.map(normalizePhotonFeature).filter(Boolean);
}

async function fetchNominatimFallback(query, signal) {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
    `${query}, Ballari, Karnataka`
  )}&limit=6&viewbox=76.75,15.30,77.10,15.00&bounded=0`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data) ? data.map(normalizeNominatimItem).filter(Boolean) : [];
}

/**
 * Searches matching local Ballari landmarks + Photon OSM (with Nominatim fallback)
 * and returns deduplicated `{ id, name, subtitle, lat, lng, isLocalHub }` entries.
 */
export async function searchPlaces(query, { signal } = {}) {
  const trimmed = String(query || '').trim();
  const localMatches = filterLocalBallariPlaces(trimmed);

  if (trimmed.length < 2) {
    return localMatches;
  }

  const cacheKey = trimmed.toLowerCase();
  if (SEARCH_CACHE.has(cacheKey)) {
    return SEARCH_CACHE.get(cacheKey);
  }

  const timeoutController = new AbortController();
  const abortFromCaller = () => timeoutController.abort();
  signal?.addEventListener('abort', abortFromCaller, { once: true });
  const timeoutId = setTimeout(() => timeoutController.abort(), 5000);

  let remoteMatches = [];
  try {
    remoteMatches = await fetchPhotonPlaces(trimmed, timeoutController.signal);
  } catch (err) {
    if (signal?.aborted) throw err;
    remoteMatches = [];
  }

  if (remoteMatches.length === 0 && !signal?.aborted && !timeoutController.signal.aborted) {
    try {
      remoteMatches = await fetchNominatimFallback(trimmed, timeoutController.signal);
    } catch (err) {
      if (signal?.aborted) throw err;
      remoteMatches = [];
    }
  }

  clearTimeout(timeoutId);
  signal?.removeEventListener('abort', abortFromCaller);

  const merged = deduplicatePlaces([...localMatches, ...remoteMatches]);
  if (merged.length > 0) {
    if (SEARCH_CACHE.size >= MAX_CACHE_SIZE) {
      const oldestKey = SEARCH_CACHE.keys().next().value;
      SEARCH_CACHE.delete(oldestKey);
    }
    SEARCH_CACHE.set(cacheKey, merged);
  }
  return merged;
}

/**
 * Creates a debounced (`300ms`) wrapper around `searchPlaces` that aborts stale requests.
 */
export function createDebouncedPlaceSearch(delayMs = PLACE_SEARCH_DEBOUNCE_MS) {
  let timerId = null;
  let activeController = null;

  return {
    search(query, callback) {
      if (timerId) clearTimeout(timerId);
      if (activeController) {
        activeController.abort();
        activeController = null;
      }

      const trimmed = String(query || '').trim();
      const instantLocal = filterLocalBallariPlaces(trimmed);

      if (trimmed.length < 2) {
        callback({ results: instantLocal, loading: false });
        return;
      }

      callback({ results: instantLocal, loading: true });

      const controller = new AbortController();
      activeController = controller;

      timerId = setTimeout(async () => {
        try {
          const results = await searchPlaces(trimmed, { signal: controller.signal });
          if (!controller.signal.aborted) {
            callback({ results, loading: false });
          }
        } catch (err) {
          if (err?.name !== 'AbortError') {
            callback({ results: instantLocal, loading: false });
          }
        }
      }, delayMs);
    },
    cancel() {
      if (timerId) clearTimeout(timerId);
      if (activeController) {
        activeController.abort();
        activeController = null;
      }
    },
  };
}
