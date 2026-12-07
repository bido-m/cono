import { withCache } from "./ttlCache.js";

const GEO_CACHE_TTL_MS = 600_000;
const GEO_TIMEOUT_MS = 3500;

const SHORT_MAP_HOSTS = new Set(["maps.app.goo.gl", "goo.gl", "g.co"]);
const ALLOWED_MAP_REDIRECT_HOSTS = new Set([
  "maps.app.goo.gl",
  "goo.gl",
  "g.co",
  "maps.google.com",
  "www.google.com",
  "google.com",
  "maps.apple.com",
]);

const isValidCoordPair = (lat, lng) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lng) <= 180 &&
  !(lat === 0 && lng === 0);

/**
 * Extracts latitude/longitude coordinates from Google/Apple Maps links or raw coordinate strings.
 */
export const extractCoordsFromText = (rawText = "") => {
  const input = String(rawText || "");
  if (!input) return [];

  const found = [];
  const seen = new Set();

  const pushPair = (latStr, lngStr) => {
    const lat = Number(latStr);
    const lng = Number(lngStr);
    if (!isValidCoordPair(lat, lng)) return;
    const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    if (!seen.has(key)) {
      seen.add(key);
      found.push({ lat, lng });
    }
  };

  const patterns = [
    /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/g,
    /[?&](?:q|query|ll|center|sll|destination)=(-?\d{1,2}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/gi,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/g,
    /(?:^|\s)(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})(?=\s|$)/g,
  ];

  for (const regex of patterns) {
    let match;
    while ((match = regex.exec(input)) !== null) {
      pushPair(match[1], match[2]);
    }
  }

  return found;
};

const isAllowedMapHost = (hostname = "", strictShort = false) => {
  const host = String(hostname).toLowerCase();
  if (strictShort) return SHORT_MAP_HOSTS.has(host);
  return ALLOWED_MAP_REDIRECT_HOSTS.has(host) || host.endsWith(".google.com");
};

/**
 * Safely follows short Google Maps redirects (maps.app.goo.gl / goo.gl/maps) without SSRF exposure.
 */
export const expandShortMapUrls = async (rawText = "") => {
  const urls = String(rawText || "").match(/https?:\/\/[^\s<>()]+/gi) || [];
  const coords = [];
  const placeHints = [];

  for (const rawUrl of urls.slice(0, 3)) {
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      continue;
    }
    if (!isAllowedMapHost(parsed.hostname, true)) continue;
    if (
      (parsed.hostname === "goo.gl" || parsed.hostname === "g.co") &&
      !parsed.pathname.startsWith("/maps")
    ) {
      continue;
    }

    let currentUrl = parsed.toString();
    for (let hop = 0; hop < 3; hop += 1) {
      try {
        const res = await fetch(currentUrl, {
          method: "GET",
          redirect: "manual",
          signal: AbortSignal.timeout(GEO_TIMEOUT_MS),
        });
        const loc = res.headers.get("location");
        if (!loc) break;
        const nextUrl = new URL(loc, currentUrl);
        if (!isAllowedMapHost(nextUrl.hostname, false)) break;
        currentUrl = nextUrl.toString();
        const extracted = extractCoordsFromText(currentUrl);
        if (extracted.length > 0) {
          coords.push(...extracted);
          break;
        }
        const qParam = nextUrl.searchParams.get("q");
        if (qParam && !/^-?\d/.test(qParam)) {
          placeHints.push(qParam.trim());
        }
      } catch {
        break;
      }
    }
  }

  return { coords, placeHints };
};

const formatUniqueParts = (parts = []) => {
  const cleaned = [];
  for (const part of parts) {
    const val = String(part || "").trim();
    if (val && !cleaned.includes(val)) {
      cleaned.push(val);
    }
  }
  return cleaned.join("، ");
};

const fetchPhotonAddress = async (lat, lng) => {
  const url = `https://photon.komoot.io/reverse?lon=${lng}&lat=${lat}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(GEO_TIMEOUT_MS) });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  const props = data?.features?.[0]?.properties;
  if (!props) return null;
  return (
    formatUniqueParts([
      props.name,
      props.street,
      props.district,
      props.city || props.town || props.county,
      props.state,
    ]) || null
  );
};

const fetchBigDataCloudAddress = async (lat, lng) => {
  const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=ar`;
  const res = await fetch(url, { signal: AbortSignal.timeout(GEO_TIMEOUT_MS) });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  if (!data) return null;
  return (
    formatUniqueParts([
      data.locality,
      data.city,
      data.principalSubdivision,
    ]) || null
  );
};

/**
 * Reverse-geocodes GPS coordinates into an Arabic street/district/city string (cached 10m).
 * Never throws; returns null if providers fail or timeout.
 */
export const reverseGeocode = async (lat, lng) => {
  if (!isValidCoordPair(Number(lat), Number(lng))) return null;
  const cacheKey = `geo:${Number(lat).toFixed(4)},${Number(lng).toFixed(4)}`;

  return await withCache(cacheKey, GEO_CACHE_TTL_MS, async () => {
    try {
      const [photon, bdc] = await Promise.allSettled([
        fetchPhotonAddress(lat, lng),
        fetchBigDataCloudAddress(lat, lng),
      ]);
      if (photon.status === "fulfilled" && photon.value) {
        return photon.value;
      }
      if (bdc.status === "fulfilled" && bdc.value) {
        return bdc.value;
      }
      return null;
    } catch {
      return null;
    }
  });
};

/**
 * Enriches incoming customer text with resolved street/district/city details
 * from WhatsApp/Messenger/Instagram location coordinates or Google/Apple Maps links.
 */
export const enrichLocationContext = async ({
  text = "",
  coordsList = [],
} = {}) => {
  const baseText = String(text || "");
  const inlineCoords = extractCoordsFromText(baseText);
  const { coords: expandedCoords, placeHints } =
    await expandShortMapUrls(baseText);

  const merged = [];
  const seen = new Set();
  for (const item of [...coordsList, ...inlineCoords, ...expandedCoords]) {
    const lat = Number(item?.lat);
    const lng = Number(item?.lng);
    if (!isValidCoordPair(lat, lng)) continue;
    const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push({ lat, lng, label: item?.label || null });
    }
  }

  const lines = [];
  for (const pt of merged.slice(0, 2)) {
    const resolved = await reverseGeocode(pt.lat, pt.lng);
    if (resolved) {
      lines.push(`العنوان التقريبي من الخريطة: ${resolved}`);
    } else if (pt.label) {
      lines.push(`العنوان المرسل من الخريطة: ${pt.label}`);
    }
  }

  for (const hint of placeHints.slice(0, 2)) {
    if (!lines.some((l) => l.includes(hint))) {
      lines.push(`وصف المكان من الرابط: ${hint}`);
    }
  }

  if (lines.length === 0) return baseText;
  return `${baseText ? `${baseText}\n` : ""}${lines.join("\n")}`;
};
