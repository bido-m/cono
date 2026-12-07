import { getCache, setCache } from "./ttlCache.js";

const GEO_CACHE_TTL_MS = 600_000;
const GEO_TIMEOUT_MS = 6000;
const HTML_HEAD_READ_LIMIT = 16_384;
const CRAWLER_HEADERS = {
  "User-Agent": "facebookexternalhit/1.1",
  "Accept-Language": "ar,en;q=0.9",
};
const OSM_HEADERS = {
  "User-Agent": "cono-assistant/1.0",
};
const NOMINATIM_HEADERS = {
  "User-Agent": "cono-assistant/1.0",
  "Accept-Language": "ar",
};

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
const META_LINK_WRAPPERS = new Set([
  "l.instagram.com",
  "l.facebook.com",
  "lm.facebook.com",
  "l.messenger.com",
]);

const isValidCoordPair = (lat, lng) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lng) <= 180 &&
  !(lat === 0 && lng === 0);

const decodeHtmlEntities = (text = "") =>
  String(text || "")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");

const cleanPlaceText = (raw = "") => {
  let str = decodeHtmlEntities(String(raw || ""));
  try {
    str = decodeURIComponent(str.replace(/\+/g, " "));
  } catch {
    str = str.replace(/\+/g, " ");
  }
  return str
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/\s+/g, " ")
    .trim();
};

/**
 * Unwraps Meta external link wrappers (e.g. l.instagram.com/?u=...) safely.
 */
export const unwrapMetaRedirectUrl = (rawUrl = "") => {
  let current = String(rawUrl || "").trim();
  for (let i = 0; i < 2; i += 1) {
    let parsed;
    try {
      parsed = new URL(current);
    } catch {
      break;
    }
    if (!META_LINK_WRAPPERS.has(parsed.hostname.toLowerCase())) break;
    const target = parsed.searchParams.get("u");
    if (!target || !/^https?:\/\//i.test(target)) break;
    current = target;
  }
  return current;
};

const extractAndUnwrapUrls = (rawText = "") => {
  const matches = String(rawText || "").match(/https?:\/\/[^\s<>()]+/gi) || [];
  const urls = [];
  const seen = new Set();
  for (const raw of matches) {
    const unwrapped = unwrapMetaRedirectUrl(raw);
    if (!seen.has(unwrapped)) {
      seen.add(unwrapped);
      urls.push(unwrapped);
    }
  }
  return urls;
};

const isAllowedMapHost = (hostname = "", strictShort = false) => {
  const host = String(hostname).toLowerCase();
  if (strictShort) return SHORT_MAP_HOSTS.has(host);
  return (
    ALLOWED_MAP_REDIRECT_HOSTS.has(host) ||
    /^(?:www\.|maps\.)?google\.(?:com?\.)?[a-z]{2,3}$/i.test(host)
  );
};

const isMapUrlCandidate = (parsed) => {
  const host = parsed.hostname.toLowerCase();
  if (host === "goo.gl" || host === "g.co") {
    return parsed.pathname.startsWith("/maps");
  }
  if (host === "maps.app.goo.gl" || host === "maps.apple.com" || host.startsWith("maps.google.")) {
    return true;
  }
  if (isAllowedMapHost(host, false)) {
    return parsed.pathname.startsWith("/maps") || parsed.searchParams.has("q") || parsed.searchParams.has("ll");
  }
  return false;
};

/**
 * Extracts latitude/longitude coordinates from Google/Apple Maps links, wrapped URLs,
 * DMS coordinate strings (30°46'23.4"N 30°59'55.8"E), or raw coordinate pairs.
 */
export const extractCoordsFromText = (rawText = "") => {
  const input = String(rawText || "");
  if (!input) return [];

  const unwrappedUrls = extractAndUnwrapUrls(input);
  const scanTarget = [input, ...unwrappedUrls].join("\n");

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

  const decimalPatterns = [
    /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/g,
    /[?&](?:markers|q|query|ll|center|sll|destination)=(-?\d{1,2}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/gi,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/g,
    /(?:^|\s)(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})(?=\s|$|[),;])/g,
  ];

  for (const regex of decimalPatterns) {
    let match;
    while ((match = regex.exec(scanTarget)) !== null) {
      pushPair(match[1], match[2]);
    }
  }

  const dmsRegex =
    /(\d{1,2})°(\d{1,2})'(\d{1,2}(?:\.\d+)?)"?\s*([NS])[,\s]+(\d{1,3})°(\d{1,2})'(\d{1,2}(?:\.\d+)?)"?\s*([EW])/gi;
  let dmsMatch;
  while ((dmsMatch = dmsRegex.exec(scanTarget)) !== null) {
    const lat =
      (Number(dmsMatch[1]) + Number(dmsMatch[2]) / 60 + Number(dmsMatch[3]) / 3600) *
      (dmsMatch[4].toUpperCase() === "S" ? -1 : 1);
    const lng =
      (Number(dmsMatch[5]) + Number(dmsMatch[6]) / 60 + Number(dmsMatch[7]) / 3600) *
      (dmsMatch[8].toUpperCase() === "W" ? -1 : 1);
    pushPair(lat, lng);
  }

  return found;
};

const extractPlaceNameFromMapUrl = (parsedUrl) => {
  const placeMatch = parsedUrl.pathname.match(/\/maps\/place\/([^/]+)/i);
  if (placeMatch?.[1]) {
    const decoded = cleanPlaceText(placeMatch[1]);
    if (decoded && !/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(decoded)) {
      return decoded;
    }
  }

  for (const param of ["q", "query", "destination"]) {
    const val = parsedUrl.searchParams.get(param);
    if (val) {
      const cleaned = cleanPlaceText(val);
      if (cleaned && !/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(cleaned)) {
        return cleaned;
      }
    }
  }

  return null;
};

const extractMetaTagContent = (html = "", attrName, attrValue) => {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(
      `<meta[^>]*${attrName}=["']${escaped}["'][^>]*content=["']([^"']+)["'][^>]*>`,
      "i",
    ),
    new RegExp(
      `<meta[^>]*content=["']([^"']+)["'][^>]*${attrName}=["']${escaped}["'][^>]*>`,
      "i",
    ),
  ];
  for (const rx of patterns) {
    const match = rx.exec(html);
    if (match?.[1]) return match[1];
  }
  return null;
};

const isGenericMapLabel = (label = "") =>
  !label || /^(?:google maps|خرائط\s*google|apple maps)$/i.test(label.trim());

const extractMetadataFromMapHtml = (html = "", hasUrlPlaceQuery = false) => {
  const coords = [];
  const placeHints = [];

  const rawTitle =
    extractMetaTagContent(html, "property", "og:title") ||
    extractMetaTagContent(html, "itemprop", "name");
  const cleanTitle = rawTitle ? cleanPlaceText(rawTitle) : null;
  if (cleanTitle && !isGenericMapLabel(cleanTitle)) {
    placeHints.push(cleanTitle);
  }

  const rawImg =
    extractMetaTagContent(html, "property", "og:image") ||
    extractMetaTagContent(html, "itemprop", "image");
  if (rawImg) {
    const decodedImg = decodeHtmlEntities(rawImg).replace(/%2C/gi, ",");
    const markerMatch = decodedImg.match(/[?&]markers=(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/i);
    if (markerMatch) {
      const lat = Number(markerMatch[1]);
      const lng = Number(markerMatch[2]);
      if (isValidCoordPair(lat, lng)) coords.push({ lat, lng });
    } else if (hasUrlPlaceQuery || placeHints.length > 0) {
      const centerMatch = decodedImg.match(/[?&](?:center|ll)=(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/i);
      if (centerMatch) {
        const lat = Number(centerMatch[1]);
        const lng = Number(centerMatch[2]);
        if (isValidCoordPair(lat, lng)) coords.push({ lat, lng });
      }
    }
  }

  return { coords, placeHints };
};

const readHtmlHeadPrefix = async (res, maxBytes = HTML_HEAD_READ_LIMIT) => {
  if (!res.body?.getReader) {
    return (await res.text()).slice(0, maxBytes);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let html = "";
  try {
    while (html.length < maxBytes) {
      const { value, done } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
      if (html.includes('property="og:image"') && html.includes('property="og:site_name"')) {
        break;
      }
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  return html;
};

/**
 * Safely follows short and full Google/Apple Maps URLs without SSRF exposure,
 * reading OpenGraph pin markers and place titles for named place links.
 */
export const expandShortMapUrls = async (rawText = "") => {
  const urls = extractAndUnwrapUrls(rawText);
  const coords = [];
  const placeHints = [];

  for (const rawUrl of urls.slice(0, 3)) {
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      continue;
    }
    if (!isMapUrlCandidate(parsed)) continue;

    const initialHint = extractPlaceNameFromMapUrl(parsed);
    if (initialHint) placeHints.push(initialHint);

    // If URL already contains direct coords, skip network hops cleanly
    const inlineFromUrl = extractCoordsFromText(parsed.toString());
    if (inlineFromUrl.length > 0) {
      coords.push(...inlineFromUrl);
      continue;
    }

    let currentUrl = parsed.toString();
    let hasPlaceContext = Boolean(initialHint);

    for (let hop = 0; hop < 4; hop += 1) {
      try {
        const res = await fetch(currentUrl, {
          method: "GET",
          redirect: "manual",
          headers: CRAWLER_HEADERS,
          signal: AbortSignal.timeout(GEO_TIMEOUT_MS),
        });

        const loc = res.headers.get("location");
        if (loc) {
          const nextUrl = new URL(loc, currentUrl);
          if (!isAllowedMapHost(nextUrl.hostname, false)) break;
          currentUrl = nextUrl.toString();

          const hopHint = extractPlaceNameFromMapUrl(nextUrl);
          if (hopHint) {
            placeHints.push(hopHint);
            hasPlaceContext = true;
          }

          const extracted = extractCoordsFromText(currentUrl);
          if (extracted.length > 0) {
            coords.push(...extracted);
            break;
          }
          continue;
        }

        // Destination 200 HTML (e.g. named Google Maps place with Place ID): read og:image markers + og:title from <head>
        if (res.ok) {
          const cType = (res.headers.get("content-type") || "").toLowerCase();
          if (cType.includes("text/html")) {
            const html = await readHtmlHeadPrefix(res);
            const meta = extractMetadataFromMapHtml(html, hasPlaceContext);
            coords.push(...meta.coords);
            if (meta.placeHints.length > 0) {
              placeHints.unshift(...meta.placeHints);
            }
          }
        }
        break;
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
    if (val && !cleaned.some((existing) => existing === val || existing.includes(val))) {
      cleaned.push(val);
    }
  }
  return cleaned.join("، ");
};

const combineStreetAndHouse = (houseNumber, street) => {
  const house = String(houseNumber || "").trim();
  const road = String(street || "").trim();
  if (house && road) return `${house} ${road}`;
  if (road) return road;
  if (house) return `رقم ${house}`;
  return null;
};

const fetchPhotonAddress = async (lat, lng) => {
  const url = `https://photon.komoot.io/reverse?lon=${lng}&lat=${lat}`;
  const res = await fetch(url, {
    headers: OSM_HEADERS,
    signal: AbortSignal.timeout(GEO_TIMEOUT_MS),
  });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  const props = data?.features?.[0]?.properties;
  if (!props) return null;

  const streetLine = combineStreetAndHouse(props.housenumber, props.street);
  const placeName =
    props.name && props.name !== props.street ? props.name : null;

  return (
    formatUniqueParts([
      streetLine,
      placeName,
      props.district || props.locality,
      props.city || props.town || props.county,
      props.state,
    ]) || null
  );
};

const fetchNominatimAddress = async (lat, lng) => {
  const url = `https://nominatim.openstreetmap.org/reverse?format=json&accept-language=ar&lat=${lat}&lon=${lng}`;
  const res = await fetch(url, {
    headers: NOMINATIM_HEADERS,
    signal: AbortSignal.timeout(GEO_TIMEOUT_MS),
  });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  const addr = data?.address;
  if (!addr) return null;

  const streetLine = combineStreetAndHouse(addr.house_number, addr.road);
  return (
    formatUniqueParts([
      streetLine,
      addr.neighbourhood || addr.suburb || addr.quarter || addr.village,
      addr.city || addr.town || addr.county,
      addr.state,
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
 * Prioritizes street-level OSM providers (Photon -> Nominatim -> BigDataCloud).
 */
export const reverseGeocode = async (lat, lng) => {
  if (!isValidCoordPair(Number(lat), Number(lng))) return null;
  const cacheKey = `geo:v2:${Number(lat).toFixed(4)},${Number(lng).toFixed(4)}`;
  const cached = getCache(cacheKey);
  if (cached !== undefined) return cached;

  try {
    const [photon, nominatim, bdc] = await Promise.allSettled([
      fetchPhotonAddress(lat, lng),
      fetchNominatimAddress(lat, lng),
      fetchBigDataCloudAddress(lat, lng),
    ]);
    const resolved =
      (photon.status === "fulfilled" && photon.value) ||
      (nominatim.status === "fulfilled" && nominatim.value) ||
      (bdc.status === "fulfilled" && bdc.value) ||
      null;
    if (resolved) {
      setCache(cacheKey, resolved, GEO_CACHE_TTL_MS);
    }
    return resolved;
  } catch {
    return null;
  }
};

export const hasLocationSignal = (text = "") => {
  const str = String(text || "");
  if (!str) return false;
  return (
    /https?:\/\/[^\s]*?(?:maps\.|goo\.gl|g\.co|l\.instagram\.com|facebook\.com|messenger\.com)/i.test(str) ||
    /\d{1,2}°\d{1,2}'/.test(str) ||
    /(?:^|\s)-?\d{1,2}\.\d{4,}\s*,\s*-?\d{1,3}\.\d{4,}(?=\s|$)/.test(str)
  );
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
  for (const hint of placeHints.slice(0, 3)) {
    const cleaned = cleanPlaceText(hint);
    if (!cleaned) continue;
    const prefix = cleaned.split(/[،,·-]/)[0].trim().toLowerCase();
    const alreadyCovered = lines.some(
      (l) => l.includes(cleaned) || (prefix.length >= 4 && l.toLowerCase().includes(prefix)),
    );
    if (!alreadyCovered) {
      lines.push(`اسم المكان من الخريطة: ${cleaned}`);
    }
  }

  for (const pt of merged.slice(0, 2)) {
    const resolved = await reverseGeocode(pt.lat, pt.lng);
    if (resolved) {
      lines.push(`العنوان التقريبي من الخريطة: ${resolved}`);
    } else if (pt.label) {
      lines.push(`العنوان المرسل من الخريطة: ${pt.label}`);
    }
  }

  if (lines.length === 0) return baseText;
  return `${baseText ? `${baseText}\n` : ""}${lines.join("\n")}`;
};
