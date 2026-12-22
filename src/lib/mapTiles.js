const runtimeEnv = typeof window !== 'undefined' && window.__ENV__ ? window.__ENV__ : {};

export const OPENFREEMAP_ATTRIBUTION = '© OpenFreeMap © OpenMapTiles © OpenStreetMap contributors';
export const MAPTILER_ATTRIBUTION = '© MapTiler © OpenStreetMap contributors';

export const OPENFREEMAP_STYLES = {
  light: 'https://tiles.openfreemap.org/styles/liberty',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};

export function getMapTilerKey() {
  return String(
    import.meta.env.VITE_MAPTILER_KEY || runtimeEnv.VITE_MAPTILER_KEY || ''
  ).trim();
}

export function hasMapTilerKey() {
  return Boolean(getMapTilerKey());
}

export function getOpenFreeMapStyleUrl(theme = 'dark') {
  return theme === 'light' ? OPENFREEMAP_STYLES.light : OPENFREEMAP_STYLES.dark;
}

export function getMapTilerVectorStyleUrl(theme = 'dark') {
  const key = getMapTilerKey();
  if (!key) return null;
  return theme === 'light'
    ? `https://api.maptiler.com/maps/streets-v2/style.json?key=${key}`
    : `https://api.maptiler.com/maps/dataviz-dark/style.json?key=${key}`;
}

export function getMapTilerSatelliteStyleSpec() {
  const key = getMapTilerKey();
  if (!key) return null;
  return {
    version: 8,
    sources: {
      'maptiler-satellite': {
        type: 'raster',
        tiles: [`https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=${key}`],
        tileSize: 512,
        maxzoom: 18,
        attribution: MAPTILER_ATTRIBUTION,
      },
    },
    layers: [
      {
        id: 'maptiler-satellite-layer',
        type: 'raster',
        source: 'maptiler-satellite',
      },
    ],
  };
}
