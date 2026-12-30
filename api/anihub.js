
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const BASE_URL = "https://api.anihub.com.tr";
const HOME_URL = "https://anihub.com.tr/";

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  Origin: "https://anihub.com.tr",
  Referer: HOME_URL
};

const TRACKING_PARAMS = ["fbclid", "gclid", "msclkid"];

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Range");
  res.setHeader(
    "Access-Control-Expose-Headers",
    "Content-Length, Content-Range, Accept-Ranges"
  );
}

function json(res, status, data) {
  return res.status(status).json(data);
}

function getUrl(req) {
  const protocol = req.headers["x-forwarded-proto"] || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host;

  if (!host) throw new Error("Sunucu adresi bulunamadı.");

  return new URL(req.url || "/", `${protocol}://${host}`);
}

async function fetchSafe(url, options = {}, timeout = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });

    return response;
  } catch (error) {
    clearTimeout(timer);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function absoluteUrl(value) {
  if (!value) return "";

  try {
    return new URL(value, HOME_URL).href;
  } catch {
    return "";
  }
}

function cleanText(value = "") {
  return String(value)
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function findSection(html, names) {
  const headings = [
    ...html.matchAll(/<h([12])\b[^>]*>([\s\S]*?)<\/h\1>/gi)
  ];

  for (const heading of headings) {
    const title = cleanText(heading[2]).toLocaleLowerCase("tr-TR");

    if (!names.some(name =>
      title.includes(name.toLocaleLowerCase("tr-TR"))
    )) continue;

    const start = heading.index;
    const sectionStart = html.lastIndexOf("<section", start);
    const sectionClose = html.lastIndexOf("</section>", start);

    if (sectionStart > sectionClose) {
      const end = html.indexOf("</section>", start);

      if (end !== -1) {
        return html.slice(sectionStart, end + 10);
      }
    }

    const next = headings.find(item =>
      item.index > start && Number(item[1]) <= Number(heading[1])
    );

    return html.slice(start, next ? next.index : html.length);
  }

  return "";
}

function extractCards(html) {
  if (!html) return [];

  const result = [];
  const seen = new Set();

  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const attrs = match[1];
    const content = match[2];

    const hrefMatch = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (!hrefMatch) continue;

    const href = absoluteUrl(hrefMatch[1]);

    if (!href || !/^https:\/\/(?:www\.)?anihub\.com\.tr\/anime\//i.test(href)) {
      continue;
    }

    const imageMatch = content.match(/<img\b([^>]*)>/i);
    const imageAttrs = imageMatch?.[1] || "";

    const src =
      imageAttrs.match(/\b(?:src|data-src|data-lazy-src)\s*=\s*["']([^"']+)["']/i)?.[1] ||
      "";

    const alt =
      imageAttrs.match(/\balt\s*=\s*["']([^"']+)["']/i)?.[1] ||
      "";

    const titleAttr =
      attrs.match(/\btitle\s*=\s*["']([^"']+)["']/i)?.[1] ||
      attrs.match(/\baria-label\s*=\s*["']([^"']+)["']/i)?.[1] ||
      "";

    const title = cleanText(alt || titleAttr || content);

    if (title.length < 2 || seen.has(href)) continue;

    seen.add(href);

    result.push({
      title,
      href,
      image: absoluteUrl(src)
    });
  }

  return result;
}

async function fetchAniHubHome() {
  const response = await fetchSafe(HOME_URL, {
    method: "GET",
    headers: {
      ...HEADERS,
      Accept: "text/html,application/xhtml+xml"
    }
  });

  if (!response.ok) {
    throw new Error(`AniHub ana sayfası HTTP ${response.status}`);
  }

  return response.text();
}

function getWeeklyList(html) {
  return extractCards(
    findSection(html, ["Haftanın En Çok İzlenenleri"])
  ).slice(0, 10);
}

function getPopularList(html) {
  const categories = [
    "Aksiyon Kategorisinde En Çok İzlenenler",
    "Shounen Kategorisinde En Çok İzlenenler",
    "Fantastik Kategorisinde En Çok İzlenenler",
    "Macera Kategorisinde En Çok İzlenenler",
    "Dram Kategorisinde En Çok İzlenenler"
  ];

  const result = [];
  const seen = new Set();

  for (const category of categories) {
    const items = extractCards(findSection(html, [category]));

    for (const item of items) {
      if (seen.has(item.href)) continue;

      seen.add(item.href);
      result.push(item);
    }
  }

  return result.slice(0, 20);
}

async function handleRanking(res, action) {
  const html = await fetchAniHubHome();

  const data = action === "weekly"
    ? getWeeklyList(html)
    : getPopularList(html);

  res.setHeader(
    "Cache-Control",
    "public, s-maxage=600, stale-while-revalidate=3600"
  );

  return json(res, 200, {
    success: true,
    data,
    count: data.length,
    updatedAt: new Date().toISOString()
  });
}

function isAllowedHost(hostname) {
  const host = hostname.toLowerCase();

  return (
    host === "anihub.com.tr" ||
    host.endsWith(".anihub.com.tr")
  );
}

function rewriteStreamUrl(url, req) {
  const origin = getUrl(req).origin;

  return `${origin}/api/anihub?action=stream&url=${encodeURIComponent(url)}`;
}

function rewritePlaylist(content, originalUrl, req) {
  return content.split(/\r?\n/).map(line => {
    const trimmed = line.trim();

    if (!trimmed) return line;

    if (trimmed.startsWith("#")) {
      return line.replace(/URI="([^"]+)"/g, (_, uri) => {
        try {
          const absolute = new URL(uri, originalUrl).href;
          const parsed = new URL(absolute);

          if (
            parsed.protocol !== "https:" ||
            !isAllowedHost(parsed.hostname)
          ) {
            return `URI="${uri}"`;
          }

          return `URI="${rewriteStreamUrl(absolute, req)}"`;
        } catch {
          return `URI="${uri}"`;
        }
      });
    }

    try {
      const absolute = new URL(trimmed, originalUrl).href;
      const parsed = new URL(absolute);

      if (
        parsed.protocol !== "https:" ||
        !isAllowedHost(parsed.hostname)
      ) {
        return line;
      }

      return rewriteStreamUrl(absolute, req);
    } catch {
      return line;
    }
  }).join("\n");
}

async function handleToken(req, res, params) {
  if (req.method !== "POST") {
    return json(res, 405, {
      success: false,
      error: "POST gerekli."
    });
  }

  const key = params.get("key");

  if (!key) {
    return json(res, 400, {
      success: false,
      error: "Token anahtarı eksik."
    });
  }

  const response = await fetchSafe(
    `${BASE_URL}/v1/video-tokens`,
    {
      method: "POST",
      headers: {
        ...HEADERS,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        masterPlaylistKey: key
      })
    }
  );

  const body = await response.text();

  res.status(response.status);
  res.setHeader(
    "Content-Type",
    response.headers.get("content-type") || "application/json"
  );

  return res.send(body);
}

async function handleStream(req, res, params) {
  const streamUrl = params.get("url");

  if (!streamUrl) {
    return json(res, 400, {
      success: false,
      error: "Video adresi eksik."
    });
  }

  let target;

  try {
    target = new URL(streamUrl);
  } catch {
    return json(res, 400, {
      success: false,
      error: "Geçersiz video adresi."
    });
  }

  if (
    target.protocol !== "https:" ||
    !isAllowedHost(target.hostname)
  ) {
    return json(res, 403, {
      success: false,
      error: "Bu video adresine izin verilmiyor."
    });
  }

  const headers = {
    ...HEADERS,
    Accept: "*/*",
    "Accept-Encoding": "identity"
  };

  if (req.headers.range) {
    headers.Range = req.headers.range;
  }

  const response = await fetchSafe(
    target.href,
    {
      method: "GET",
      headers,
      redirect: "follow"
    },
    30000
  );

  const finalUrl = response.url || target.href;
  const finalTarget = new URL(finalUrl);

  if (
    finalTarget.protocol !== "https:" ||
    !isAllowedHost(finalTarget.hostname)
  ) {
    await response.body?.cancel();

    return json(res, 403, {
      success: false,
      error: "Video CDN yönlendirmesine izin verilmiyor."
    });
  }

  const contentType =
    response.headers.get("content-type") ||
    "application/octet-stream";

  const isPlaylist =
    finalTarget.pathname.toLowerCase().endsWith(".m3u8") ||
    target.pathname.toLowerCase().endsWith(".m3u8") ||
    contentType.toLowerCase().includes("mpegurl");

  res.status(response.status);

  if (isPlaylist) {
    res.setHeader(
      "Content-Type",
      "application/vnd.apple.mpegurl"
    );

    res.setHeader("Cache-Control", "no-store");

    if (!response.ok) {
      return res.send(await response.text());
    }

    const playlist = await response.text();

    return res.send(
      rewritePlaylist(playlist, finalUrl, req)
    );
  }

  res.setHeader("Content-Type", contentType);

  for (const name of [
    "content-range",
    "accept-ranges",
    "cache-control",
    "content-length"
  ]) {
    const value = response.headers.get(name);

    if (value) {
      const headerName = name.replace(
        /(^|-)(\w)/g,
        (_, a, b) => a + b.toUpperCase()
      );

      res.setHeader(headerName, value);
    }
  }

  if (!response.body) {
    return res.end();
  }

  try {
    const readable = Readable.fromWeb(response.body);

    await pipeline(readable, res);
  } catch (error) {
    console.error("Video akış aktarım hatası:", error);

    if (!res.headersSent) {
      return json(res, 502, {
        success: false,
        error: "Video akışı aktarılamadı."
      });
    }

    if (!res.destroyed) {
      res.destroy(error);
    }
  }
}

async function handleApiProxy(req, res, params) {
  let path = params.get("path") || "";

  if (!path) {
    return json(res, 400, {
      success: false,
      error: "API yolu eksik."
    });
  }

  path = path.startsWith("/") ? path : `/${path}`;

  if (!path.startsWith("/v1/")) {
    path = `/v1${path}`;
  }

  if (
    path.includes("..") ||
    path.includes("\\") ||
    path.includes("://")
  ) {
    return json(res, 400, {
      success: false,
      error: "Geçersiz API yolu."
    });
  }

  const target = new URL(path, BASE_URL);

  for (const [key, value] of params.entries()) {
    if (
      key === "path" ||
      key === "action" ||
      key.startsWith("utm_") ||
      TRACKING_PARAMS.includes(key)
    ) {
      continue;
    }

    target.searchParams.append(key, value);
  }

  const headers = { ...HEADERS };

  if (req.headers.range) {
    headers.Range = req.headers.range;
  }

  const options = {
    method: req.method,
    headers
  };

  if (req.method === "POST" && req.body != null) {
    options.body =
      typeof req.body === "string"
        ? req.body
        : JSON.stringify(req.body);

    headers["Content-Type"] =
      req.headers["content-type"] || "application/json";
  }

  const response = await fetchSafe(
    target.href,
    options,
    25000
  );

  const body = await response.text();

  res.status(response.status);

  res.setHeader(
    "Content-Type",
    response.headers.get("content-type") || "application/json"
  );

  const cache = response.headers.get("cache-control");

  if (cache) {
    res.setHeader("Cache-Control", cache);
  }

  return res.send(body);
}

export default async function handler(req, res) {
  cors(res);

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  try {
    const params = getUrl(req).searchParams;
    const action = params.get("action");

    if (action === "weekly" || action === "popular") {
      return await handleRanking(res, action);
    }

    if (action === "token") {
      return await handleToken(req, res, params);
    }

    if (action === "stream") {
      return await handleStream(req, res, params);
    }

    if (req.method !== "GET" && req.method !== "POST") {
      return json(res, 405, {
        success: false,
        error: "Desteklenmeyen istek yöntemi."
      });
    }

    return await handleApiProxy(req, res, params);

  } catch (error) {
    console.error("AniHub API hatası:", error);

    const timeout =
      error.name === "AbortError" ||
      error.name === "TimeoutError";

    return json(res, timeout ? 504 : 502, {
      success: false,
      error: timeout
        ? "AniHub sunucusu zamanında cevap vermedi."
        : error.message || "AniHub bağlantı hatası."
    });
  }
}
