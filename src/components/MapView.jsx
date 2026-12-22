import React, { useEffect, useRef, useState } from 'react';
import {
  Map as MapLibreMap,
  Marker,
  AttributionControl,
  LngLatBounds,
  setWorkerUrl,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Layers, LocateFixed, MapPinOff, Minus, Plus } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import {
  BALLARI_CITY_CENTER,
  BITM_CAMPUS_COORDS,
  estimateTravelMins,
  findNearestBallariPlace,
  haversineKm,
} from '../data/ballariLocations';
import {
  getMapTilerSatelliteStyleSpec,
  getMapTilerVectorStyleUrl,
  getOpenFreeMapStyleUrl,
  hasMapTilerKey,
} from '../lib/mapTiles';

// [SW lng/lat, NE lng/lat] bounds covering Ballari & BITM corridor
const BALLARI_MAPLIBRE_BOUNDS = [
  [76.68, 14.95],
  [77.12, 15.32],
];

const ROUTE_SOURCE_ID = 'ridex-routes';
const ACTIVE_RIDER_STATUSES = new Set(['accepted', 'arrived', 'started']);
const STYLE_LOAD_TIMEOUT_MS = 8000;
const OSRM_CACHE = new Map();

const EMPTY_FEATURE_COLLECTION = {
  type: 'FeatureCollection',
  features: [],
};

function toLngLat(latLng) {
  return [Number(latLng[1]), Number(latLng[0])];
}

function isLowEndDevice() {
  if (typeof navigator === 'undefined') return false;
  const cores = Number(navigator.hardwareConcurrency || 8);
  const ramGb = Number(navigator.deviceMemory || 8);
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  return cores <= 4 || ramGb <= 4 || Boolean(reduced);
}

function computeBearingDeg(fromLatLng, toLatLng) {
  const toRad = (d) => (d * Math.PI) / 180;
  const toDeg = (r) => (r * 180) / Math.PI;
  const lat1 = toRad(fromLatLng[0]);
  const lat2 = toRad(toLatLng[0]);
  const dLon = toRad(toLatLng[1] - fromLatLng[1]);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function makePinElement(label, bgHex, textHex = '#FFFFFF', borderHex = '#FFFFFF') {
  const el = document.createElement('div');
  el.style.width = '28px';
  el.style.height = '28px';
  el.style.borderRadius = '9999px';
  el.style.background = bgHex;
  el.style.color = textHex;
  el.style.border = `2px solid ${borderHex}`;
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'center';
  el.style.fontFamily = 'Inter, sans-serif';
  el.style.fontSize = '10px';
  el.style.fontWeight = '700';
  el.style.boxSizing = 'border-box';
  el.style.userSelect = 'none';
  el.textContent = label;
  return el;
}

function makeRiderArrowElement() {
  const wrapper = document.createElement('div');
  wrapper.style.width = '34px';
  wrapper.style.height = '34px';
  wrapper.style.borderRadius = '9999px';
  wrapper.style.background = '#151A23';
  wrapper.style.border = '2px solid #FFFFFF';
  wrapper.style.display = 'flex';
  wrapper.style.alignItems = 'center';
  wrapper.style.justifyContent = 'center';
  wrapper.style.boxSizing = 'border-box';

  const arrow = document.createElement('div');
  arrow.style.width = '18px';
  arrow.style.height = '18px';
  arrow.style.display = 'flex';
  arrow.style.alignItems = 'center';
  arrow.style.justifyContent = 'center';
  arrow.style.transition = 'transform 180ms linear';
  arrow.innerHTML =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="#2F6FEB" stroke="#FFFFFF" stroke-width="1.6" stroke-linejoin="round"><polygon points="12 2 20 21 12 17 4 21 12 2"/></svg>';

  wrapper.appendChild(arrow);
  return { wrapper, arrow };
}

function cacheKey(points) {
  return points.map((p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join(';');
}

async function fetchOsrmLeg(points, signal) {
  const key = cacheKey(points);
  if (OSRM_CACHE.has(key)) return OSRM_CACHE.get(key);

  const coordPath = points
    .map((p) => `${Number(p[1]).toFixed(5)},${Number(p[0]).toFixed(5)}`)
    .join(';');
  const res = await fetch(
    `https://router.project-osrm.org/route/v1/driving/${coordPath}?overview=full&geometries=geojson`,
    { signal }
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const route = data?.routes?.[0];
  if (!route?.geometry?.coordinates?.length) {
    throw new Error('Empty route geometry');
  }
  const summary = {
    // OSRM geojson coordinates are already [lng, lat] for MapLibre
    lngLats: route.geometry.coordinates,
    km: Number((route.distance / 1000).toFixed(1)),
    mins: Math.max(2, Math.round(route.duration / 60)),
    fallback: false,
  };
  if (OSRM_CACHE.size > 40) {
    OSRM_CACHE.delete(OSRM_CACHE.keys().next().value);
  }
  OSRM_CACHE.set(key, summary);
  return summary;
}

function ensureRouteLayers(map, theme, routeData) {
  if (!map || !map.isStyleLoaded()) return;

  const casingColor = theme === 'light' ? '#FFFFFF' : '#0B0E13';

  if (!map.getSource(ROUTE_SOURCE_ID)) {
    map.addSource(ROUTE_SOURCE_ID, {
      type: 'geojson',
      data: routeData || EMPTY_FEATURE_COLLECTION,
    });
  } else if (routeData) {
    map.getSource(ROUTE_SOURCE_ID).setData(routeData);
  }

  if (!map.getLayer('ridex-route-trip-casing')) {
    map.addLayer({
      id: 'ridex-route-trip-casing',
      type: 'line',
      source: ROUTE_SOURCE_ID,
      filter: ['==', ['get', 'leg'], 'trip'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': casingColor,
        'line-width': 7,
        'line-opacity': 0.9,
      },
    });
  }

  if (!map.getLayer('ridex-route-trip')) {
    map.addLayer({
      id: 'ridex-route-trip',
      type: 'line',
      source: ROUTE_SOURCE_ID,
      filter: ['==', ['get', 'leg'], 'trip'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#2F6FEB',
        'line-width': 4,
        'line-opacity': 0.95,
      },
    });
  }

  if (!map.getLayer('ridex-route-pickup-casing')) {
    map.addLayer({
      id: 'ridex-route-pickup-casing',
      type: 'line',
      source: ROUTE_SOURCE_ID,
      filter: ['==', ['get', 'leg'], 'pickup'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': casingColor,
        'line-width': 7,
        'line-opacity': 0.9,
      },
    });
  }

  if (!map.getLayer('ridex-route-pickup')) {
    map.addLayer({
      id: 'ridex-route-pickup',
      type: 'line',
      source: ROUTE_SOURCE_ID,
      filter: ['==', ['get', 'leg'], 'pickup'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#2F6FEB',
        'line-width': 4,
        'line-dasharray': [2, 1.6],
        'line-opacity': 0.95,
      },
    });
  }
}

function getStyleForState(provider, theme) {
  if (provider === 'satellite') {
    return getMapTilerSatelliteStyleSpec() || getOpenFreeMapStyleUrl(theme);
  }
  if (provider === 'maptiler-vector') {
    return getMapTilerVectorStyleUrl(theme) || getOpenFreeMapStyleUrl(theme);
  }
  return getOpenFreeMapStyleUrl(theme);
}

export default function MapView({
  pickupPin,
  dropPin,
  pickTarget = 'source',
  canDropPin = false,
  onPinDrop,
  previewRequest = null,
  onRouteStatsChange,
  onRoutingLoadingChange,
  layoutSignal = 0,
  routeRetryToken = 0,
  className = '',
}) {
  const { resolvedTheme } = useTheme();
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef({ bitm: null, pickup: null, drop: null, rider: null });
  const riderArrowRef = useRef(null);
  const riderAnimFrameRef = useRef(null);
  const riderPosRef = useRef(null);
  const riderHeadingRef = useRef(0);
  const lastRoutedRiderRef = useRef(null);

  const routeDataRef = useRef(EMPTY_FEATURE_COLLECTION);
  const themeRef = useRef(resolvedTheme);
  themeRef.current = resolvedTheme;

  const pickTargetRef = useRef(pickTarget);
  pickTargetRef.current = pickTarget;
  const canDropRef = useRef(canDropPin);
  canDropRef.current = canDropPin;
  const onPinDropRef = useRef(onPinDrop);
  onPinDropRef.current = onPinDrop;

  const [styleProvider, setStyleProvider] = useState('openfreemap'); // 'openfreemap' | 'maptiler-vector' | 'satellite'
  const styleProviderRef = useRef(styleProvider);
  styleProviderRef.current = styleProvider;

  const [mapLoaded, setMapLoaded] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const loadedRef = useRef(false);
  const fallbackAttemptedRef = useRef(false);
  const loadTimerRef = useRef(null);
  const appliedStyleKeyRef = useRef('');

  const satelliteAvailable = hasMapTilerKey();

  const activePickup = previewRequest?.pickupLat
    ? [Number(previewRequest.pickupLat), Number(previewRequest.pickupLng)]
    : pickupPin?.coords || null;

  const activeDrop = previewRequest?.destLat
    ? [Number(previewRequest.destLat), Number(previewRequest.destLng)]
    : dropPin?.coords || null;

  const rideStatus = String(previewRequest?.status || '').toLowerCase();
  const allowActiveRider = ACTIVE_RIDER_STATUSES.has(rideStatus);
  const activeRider =
    allowActiveRider &&
    Number.isFinite(Number(previewRequest?.riderLat)) &&
    Number.isFinite(Number(previewRequest?.riderLng))
      ? [Number(previewRequest.riderLat), Number(previewRequest.riderLng)]
      : null;

  const riderHeadingInput =
    allowActiveRider && Number.isFinite(Number(previewRequest?.riderHeading))
      ? Number(previewRequest.riderHeading)
      : null;

  const pickupLat = activePickup ? activePickup[0] : null;
  const pickupLng = activePickup ? activePickup[1] : null;
  const dropLat = activeDrop ? activeDrop[0] : null;
  const dropLng = activeDrop ? activeDrop[1] : null;
  const riderLat = activeRider ? activeRider[0] : null;
  const riderLng = activeRider ? activeRider[1] : null;

  const triggerFailureOrSingleFallback = () => {
    if (loadTimerRef.current) {
      clearTimeout(loadTimerRef.current);
      loadTimerRef.current = null;
    }

    if (
      styleProviderRef.current === 'openfreemap' &&
      !fallbackAttemptedRef.current &&
      hasMapTilerKey()
    ) {
      fallbackAttemptedRef.current = true;
      setStyleProvider('maptiler-vector');
      return;
    }

    if (styleProviderRef.current === 'satellite' && !fallbackAttemptedRef.current) {
      fallbackAttemptedRef.current = true;
      setStyleProvider('openfreemap');
      return;
    }

    setMapFailed(true);
  };

  // 1. Mount MapLibre instance immediately centered on BITM Campus
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return undefined;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setMapFailed(true);
      return undefined;
    }

    try {
      setWorkerUrl(maplibreWorkerUrl);
      const initialStyle = getStyleForState(styleProviderRef.current, themeRef.current);
      appliedStyleKeyRef.current = `${styleProviderRef.current}:${themeRef.current}`;

      const map = new MapLibreMap({
        container: el,
        style: initialStyle,
        center: toLngLat(BITM_CAMPUS_COORDS || BALLARI_CITY_CENTER),
        zoom: 14,
        minZoom: 11,
        maxZoom: 18,
        maxBounds: BALLARI_MAPLIBRE_BOUNDS,
        pixelRatio: Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2),
        fadeDuration: 0,
        attributionControl: false,
      });

      map.addControl(new AttributionControl({ compact: true }), 'bottom-left');

      const startStyleTimeout = () => {
        if (loadTimerRef.current) clearTimeout(loadTimerRef.current);
        loadTimerRef.current = setTimeout(() => {
          if (!loadedRef.current) {
            triggerFailureOrSingleFallback();
          }
        }, STYLE_LOAD_TIMEOUT_MS);
      };

      startStyleTimeout();

      map.on('load', () => {
        loadedRef.current = true;
        if (loadTimerRef.current) {
          clearTimeout(loadTimerRef.current);
          loadTimerRef.current = null;
        }
        ensureRouteLayers(map, themeRef.current, routeDataRef.current);
        setMapLoaded(true);
        try {
          map.resize();
        } catch {
          // ignore
        }
      });

      map.on('style.load', () => {
        loadedRef.current = true;
        if (loadTimerRef.current) {
          clearTimeout(loadTimerRef.current);
          loadTimerRef.current = null;
        }
        ensureRouteLayers(map, themeRef.current, routeDataRef.current);
        setMapLoaded(true);
      });

      map.on('error', (evt) => {
        if (evt?.error?.name === 'AbortError') return;
        if (!loadedRef.current) {
          triggerFailureOrSingleFallback();
        }
      });

      map.on('click', (evt) => {
        if (!canDropRef.current) return;
        const coords = [
          Number(evt.lngLat.lat.toFixed(6)),
          Number(evt.lngLat.lng.toFixed(6)),
        ];
        const nearest = findNearestBallariPlace(coords, 1.5);
        const activeTarget = pickTargetRef.current || 'source';
        onPinDropRef.current?.(activeTarget, {
          coords,
          label: nearest ? nearest.shortName : 'Selected Pin',
          advance: activeTarget === 'source',
        });
      });

      const bitmEl = makePinElement('BITM', '#1B212C', '#E6E9EF');
      bitmEl.style.width = '36px';
      bitmEl.style.height = '24px';
      bitmEl.style.fontSize = '9px';
      markersRef.current.bitm = new Marker({
        element: bitmEl,
        anchor: 'center',
      })
        .setLngLat(toLngLat(BITM_CAMPUS_COORDS))
        .addTo(map);

      mapRef.current = map;

      const handleResize = () => {
        try {
          map.resize();
        } catch {
          // ignore
        }
      };

      let ro = null;
      if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(handleResize);
        ro.observe(el);
      }
      window.addEventListener('resize', handleResize);

      return () => {
        if (loadTimerRef.current) {
          clearTimeout(loadTimerRef.current);
          loadTimerRef.current = null;
        }
        if (riderAnimFrameRef.current) {
          cancelAnimationFrame(riderAnimFrameRef.current);
          riderAnimFrameRef.current = null;
        }
        ro?.disconnect();
        window.removeEventListener('resize', handleResize);
        try {
          map.remove();
        } catch {
          // ignore unmount cleanup
        }
        mapRef.current = null;
        markersRef.current = { bitm: null, pickup: null, drop: null, rider: null };
        loadedRef.current = false;
      };
    } catch {
      setMapFailed(true);
      return undefined;
    }
  }, []);

  // 2. React to dark/light theme or fallback/satellite style changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mapFailed) return undefined;

    const targetKey = `${styleProvider}:${resolvedTheme}`;
    if (appliedStyleKeyRef.current === targetKey) return undefined;
    appliedStyleKeyRef.current = targetKey;

    loadedRef.current = false;
    setMapLoaded(false);

    if (loadTimerRef.current) clearTimeout(loadTimerRef.current);
    loadTimerRef.current = setTimeout(() => {
      if (!loadedRef.current) {
        triggerFailureOrSingleFallback();
      }
    }, STYLE_LOAD_TIMEOUT_MS);

    try {
      map.setStyle(getStyleForState(styleProvider, resolvedTheme));
    } catch {
      triggerFailureOrSingleFallback();
    }

    return undefined;
  }, [styleProvider, resolvedTheme, mapFailed]);

  // 3. Call map.resize() on sheet open/close or layout shifts
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;
    const t = setTimeout(() => {
      try {
        map.resize();
      } catch {
        // ignore
      }
    }, 160);
    return () => clearTimeout(t);
  }, [layoutSignal]);

  // 4. Sync Pickup (A) & Drop (B) DOM markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const syncStaticPin = (key, lat, lng, label, color) => {
      const existing = markersRef.current[key];
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        if (existing) {
          existing.remove();
          markersRef.current[key] = null;
        }
        return;
      }
      const lngLat = [lng, lat];
      if (existing) {
        existing.setLngLat(lngLat);
      } else {
        markersRef.current[key] = new Marker({
          element: makePinElement(label, color, '#FFFFFF'),
          anchor: 'center',
        })
          .setLngLat(lngLat)
          .addTo(map);
      }
    };

    syncStaticPin('pickup', pickupLat, pickupLng, 'A', '#2FB380');
    syncStaticPin('drop', dropLat, dropLng, 'B', '#2F6FEB');
  }, [pickupLat, pickupLng, dropLat, dropLng]);

  // 5. Sync Live Rider marker smoothly (accepted/arrived/started only + heading rotation)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;

    if (!allowActiveRider || !Number.isFinite(riderLat) || !Number.isFinite(riderLng)) {
      if (riderAnimFrameRef.current) {
        cancelAnimationFrame(riderAnimFrameRef.current);
        riderAnimFrameRef.current = null;
      }
      if (markersRef.current.rider) {
        markersRef.current.rider.remove();
        markersRef.current.rider = null;
      }
      riderArrowRef.current = null;
      riderPosRef.current = null;
      return undefined;
    }

    const nextLatLng = [riderLat, riderLng];
    const prevLatLng = riderPosRef.current;

    let nextHeading = riderHeadingRef.current;
    if (Number.isFinite(riderHeadingInput)) {
      nextHeading = riderHeadingInput;
    } else if (prevLatLng && haversineKm(prevLatLng, nextLatLng) * 1000 > 3) {
      nextHeading = computeBearingDeg(prevLatLng, nextLatLng);
    }
    riderHeadingRef.current = nextHeading;

    if (!markersRef.current.rider) {
      const { wrapper, arrow } = makeRiderArrowElement();
      arrow.style.transform = `rotate(${Math.round(nextHeading)}deg)`;
      riderArrowRef.current = arrow;
      markersRef.current.rider = new Marker({
        element: wrapper,
        anchor: 'center',
      })
        .setLngLat(toLngLat(nextLatLng))
        .addTo(map);
      riderPosRef.current = nextLatLng;
      return undefined;
    }

    if (riderArrowRef.current) {
      riderArrowRef.current.style.transform = `rotate(${Math.round(nextHeading)}deg)`;
    }

    if (!prevLatLng || isLowEndDevice()) {
      markersRef.current.rider.setLngLat(toLngLat(nextLatLng));
      riderPosRef.current = nextLatLng;
      return undefined;
    }

    if (riderAnimFrameRef.current) {
      cancelAnimationFrame(riderAnimFrameRef.current);
    }

    const startLat = prevLatLng[0];
    const startLng = prevLatLng[1];
    const durationMs = 700;
    const startTime = performance.now();

    const step = (now) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      const ease = 1 - Math.pow(1 - t, 3);
      const curLat = startLat + (nextLatLng[0] - startLat) * ease;
      const curLng = startLng + (nextLatLng[1] - startLng) * ease;
      markersRef.current.rider?.setLngLat([curLng, curLat]);
      if (t < 1) {
        riderAnimFrameRef.current = requestAnimationFrame(step);
      } else {
        riderPosRef.current = nextLatLng;
        riderAnimFrameRef.current = null;
      }
    };

    riderAnimFrameRef.current = requestAnimationFrame(step);
    return undefined;
  }, [allowActiveRider, riderLat, riderLng, riderHeadingInput]);

  // 6. OSRM routing updated via source.setData() + fitBounds with responsive padding
  const riderDeviatedForRoute = (() => {
    if (!allowActiveRider || !Number.isFinite(riderLat) || !Number.isFinite(riderLng)) {
      lastRoutedRiderRef.current = null;
      return 'none';
    }
    const cur = [riderLat, riderLng];
    const prev = lastRoutedRiderRef.current;
    if (!prev || haversineKm(prev, cur) * 1000 >= 100) {
      lastRoutedRiderRef.current = cur;
      return `${cur[0].toFixed(4)},${cur[1].toFixed(4)}`;
    }
    return `${prev[0].toFixed(4)},${prev[1].toFixed(4)}`;
  })();

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;

    const hasPickup = Number.isFinite(pickupLat) && Number.isFinite(pickupLng);
    const hasDrop = Number.isFinite(dropLat) && Number.isFinite(dropLng);
    const hasRider =
      allowActiveRider && Number.isFinite(riderLat) && Number.isFinite(riderLng);

    if (!hasPickup || !hasDrop) {
      routeDataRef.current = EMPTY_FEATURE_COLLECTION;
      map.getSource(ROUTE_SOURCE_ID)?.setData(EMPTY_FEATURE_COLLECTION);
      onRouteStatsChange?.(null);
      onRoutingLoadingChange?.(false);
      return undefined;
    }

    const pickupPt = [pickupLat, pickupLng];
    const dropPt = [dropLat, dropLng];
    const riderPt = lastRoutedRiderRef.current || (hasRider ? [riderLat, riderLng] : null);

    const controller = new AbortController();
    onRoutingLoadingChange?.(true);

    const timer = setTimeout(async () => {
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      try {
        const showPickupLeg =
          Boolean(riderPt) && (rideStatus === 'accepted' || rideStatus === 'arrived');
        const tripPoints =
          rideStatus === 'started' && riderPt ? [riderPt, dropPt] : [pickupPt, dropPt];

        const [tripRes, pickupRes] = await Promise.all([
          fetchOsrmLeg(tripPoints, controller.signal),
          showPickupLeg
            ? fetchOsrmLeg([riderPt, pickupPt], controller.signal)
            : Promise.resolve(null),
        ]);

        if (controller.signal.aborted || !mapRef.current) return;

        const features = [
          {
            type: 'Feature',
            properties: { leg: 'trip' },
            geometry: { type: 'LineString', coordinates: tripRes.lngLats },
          },
        ];
        if (pickupRes?.lngLats?.length) {
          features.push({
            type: 'Feature',
            properties: { leg: 'pickup' },
            geometry: { type: 'LineString', coordinates: pickupRes.lngLats },
          });
        }

        const fc = { type: 'FeatureCollection', features };
        routeDataRef.current = fc;
        if (mapRef.current.isStyleLoaded()) {
          ensureRouteLayers(mapRef.current, themeRef.current, fc);
        }

        const bounds = new LngLatBounds();
        features.forEach((f) => {
          f.geometry.coordinates.forEach((c) => bounds.extend(c));
        });
        const isDesktop =
          typeof window !== 'undefined' ? window.innerWidth >= 1024 : false;
        mapRef.current.fitBounds(bounds, {
          padding: isDesktop
            ? { top: 56, right: 72, bottom: 48, left: 48 }
            : { top: 40, right: 64, bottom: 28, left: 32 },
          maxZoom: 16,
          duration: isLowEndDevice() ? 0 : 300,
        });

        onRouteStatsChange?.({
          km: tripRes.km,
          mins: tripRes.mins,
          fallback: false,
          leg1: pickupRes ? { km: pickupRes.km, mins: pickupRes.mins } : null,
          leg2: { km: tripRes.km, mins: tripRes.mins },
        });
      } catch {
        if (controller.signal.aborted || !mapRef.current) return;

        const tripPoints =
          rideStatus === 'started' && riderPt ? [riderPt, dropPt] : [pickupPt, dropPt];
        const tripKm = Number((haversineKm(tripPoints[0], tripPoints[1]) * 1.2).toFixed(1));
        const tripMins = estimateTravelMins(tripKm, 'Car');

        const showPickupLeg =
          Boolean(riderPt) && (rideStatus === 'accepted' || rideStatus === 'arrived');
        const pickupKm = showPickupLeg
          ? Number((haversineKm(riderPt, pickupPt) * 1.2).toFixed(1))
          : null;
        const pickupMins = showPickupLeg ? estimateTravelMins(pickupKm, 'Car') : null;

        const features = [
          {
            type: 'Feature',
            properties: { leg: 'trip' },
            geometry: {
              type: 'LineString',
              coordinates: tripPoints.map(toLngLat),
            },
          },
        ];
        if (showPickupLeg) {
          features.push({
            type: 'Feature',
            properties: { leg: 'pickup' },
            geometry: {
              type: 'LineString',
              coordinates: [toLngLat(riderPt), toLngLat(pickupPt)],
            },
          });
        }

        const fc = { type: 'FeatureCollection', features };
        routeDataRef.current = fc;
        if (mapRef.current.isStyleLoaded()) {
          ensureRouteLayers(mapRef.current, themeRef.current, fc);
        }

        onRouteStatsChange?.({
          km: tripKm,
          mins: tripMins,
          fallback: true,
          leg1: showPickupLeg ? { km: pickupKm, mins: pickupMins } : null,
          leg2: { km: tripKm, mins: tripMins },
        });
      } finally {
        clearTimeout(timeoutId);
        if (!controller.signal.aborted) {
          onRoutingLoadingChange?.(false);
        }
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    pickupLat,
    pickupLng,
    dropLat,
    dropLng,
    allowActiveRider,
    rideStatus,
    riderDeviatedForRoute,
    routeRetryToken,
    onRouteStatsChange,
    onRoutingLoadingChange,
  ]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({
      center: toLngLat(BITM_CAMPUS_COORDS),
      zoom: 14,
      duration: isLowEndDevice() ? 0 : 250,
    });
  };

  const handleToggleSatellite = () => {
    if (!satelliteAvailable) return;
    fallbackAttemptedRef.current = false;
    setStyleProvider((prev) => (prev === 'satellite' ? 'openfreemap' : 'satellite'));
  };

  if (mapFailed) {
    return (
      <div className={`flex w-full items-center justify-center bg-surface p-4 text-center ${className}`}>
        <div className="space-y-1.5">
          <MapPinOff className="mx-auto h-5 w-5 text-ink-tertiary" strokeWidth={1.75} />
          <p className="text-[14px] font-medium text-ink-primary">Map unavailable</p>
          <p className="text-[12px] text-ink-secondary">
            You can still pick locations below and request a ride.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={`relative w-full overflow-hidden bg-canvas ${className}`}>
      <div
        ref={containerRef}
        className={`h-full w-full ${canDropPin ? 'cursor-crosshair' : ''}`}
      />

      {/* Loading skeleton shown until MapLibre 'load' fires, then fades out */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 z-[350] bg-raised animate-pulse transition-opacity duration-200 ${
          mapLoaded ? 'opacity-0' : 'opacity-100'
        }`}
      />

      {/* Map controls: optional MapTiler Satellite (only if key exists), Recenter, Zoom +/- */}
      <div className="pointer-events-auto absolute bottom-3 right-3 z-[400] flex flex-col gap-1.5">
        {satelliteAvailable && (
          <button
            type="button"
            onClick={handleToggleSatellite}
            aria-label={styleProvider === 'satellite' ? 'Switch to street map' : 'Switch to satellite map'}
            className={`flex h-11 w-11 items-center justify-center rounded-control border border-subtle lg:h-9 lg:w-9 ${
              styleProvider === 'satellite'
                ? 'bg-accent text-accent-fg'
                : 'bg-surface text-ink-primary'
            }`}
          >
            <Layers className="h-4 w-4" strokeWidth={1.75} />
          </button>
        )}

        <button
          type="button"
          onClick={handleRecenter}
          aria-label="Recenter map on BITM"
          className="flex h-11 w-11 items-center justify-center rounded-control border border-subtle bg-surface text-ink-primary lg:h-9 lg:w-9"
        >
          <LocateFixed className="h-4 w-4" strokeWidth={1.75} />
        </button>

        <div className="flex flex-col overflow-hidden rounded-control border border-subtle bg-surface">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn({ duration: isLowEndDevice() ? 0 : 180 })}
            aria-label="Zoom in"
            className="flex h-11 w-11 items-center justify-center border-b border-divider text-ink-primary lg:h-9 lg:w-9"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut({ duration: isLowEndDevice() ? 0 : 180 })}
            aria-label="Zoom out"
            className="flex h-11 w-11 items-center justify-center text-ink-primary lg:h-9 lg:w-9"
          >
            <Minus className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </div>
  );
}
