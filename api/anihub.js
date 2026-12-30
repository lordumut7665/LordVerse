
export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Range");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const baseUrl = "https://api.anihub.com.tr";

  const headers = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept": "application/json",
    "Origin": "https://anihub.com.tr",
    "Referer": "https://anihub.com.tr/"
  };

  try {
    // Gelen URL'yi doğrudan ayrıştır.
    const incoming = new URL(req.url, "https://lordverse-nine.vercel.app");

    const path = incoming.searchParams.get("path");
    const action = incoming.searchParams.get("action");

    // Takip parametrelerini tanımla.
    const isTrackingParam = (key) => {
      const name = key.toLowerCase();

      return (
        name.startsWith("utm_") ||
        ["fbclid", "gclid", "msclkid"].includes(name)
      );
    };

    // VIDEO TOKEN
    if (action === "token") {
      const key = incoming.searchParams.get("key");

      const upstream = await fetch(`${baseUrl}/v1/video-tokens`, {
        method: "POST",
        headers: {
          ...headers,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          masterPlaylistKey: key
        })
      });

      const text = await upstream.text();

      let data;
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text.slice(0, 300) };
      }

      return res.status(upstream.status).json(data);
    }

    // VIDEO STREAM
    if (action === "stream") {
      const target = incoming.searchParams.get("url");

      if (!target) {
        return res.status(400).json({
          error: "url parametresi gerekli"
        });
      }

      const streamHeaders = {
        "User-Agent": headers["User-Agent"],
        "Referer": "https://anihub.com.tr/",
        "Origin": "https://anihub.com.tr",
        "Accept": "*/*"
      };

      if (req.headers.range) {
        streamHeaders.Range = req.headers.range;
      }

      const upstream = await fetch(target, {
        headers: streamHeaders
      });

      const contentType =
        upstream.headers.get("content-type") ||
        "application/octet-stream";

      if (
        contentType.includes("mpegurl") ||
        target.includes(".m3u8")
      ) {
        let text = await upstream.text();
        const base = new URL(target);

        text = text.replace(/URI="([^"]+)"/g, (_, uri) => {
          const abs = new URL(uri, base).toString();

          return `URI="/api/anihub?action=stream&url=${encodeURIComponent(abs)}"`;
        });

        text = text.split("\n").map(line => {
          const trimmed = line.trim();

          if (!trimmed || trimmed.startsWith("#")) {
            return line;
          }

          try {
            const abs = new URL(trimmed, base).toString();

            return `/api/anihub?action=stream&url=${encodeURIComponent(abs)}`;
          } catch {
            return line;
          }
        }).join("\n");

        res.setHeader(
          "Content-Type",
          "application/vnd.apple.mpegurl"
        );

        return res.status(200).send(text);
      }

      const buffer = Buffer.from(
        await upstream.arrayBuffer()
      );

      res.setHeader("Content-Type", contentType);
      res.setHeader("Accept-Ranges", "bytes");

      const contentRange =
        upstream.headers.get("content-range");

      if (contentRange) {
        res.setHeader("Content-Range", contentRange);
      }

      const contentLength =
        upstream.headers.get("content-length");

      if (contentLength) {
        res.setHeader("Content-Length", contentLength);
      }

      return res.status(upstream.status).send(buffer);
    }

    // NORMAL API
    if (!path) {
      return res.status(400).json({
        error: "path parametresi gerekli"
      });
    }

    const url = new URL(path, baseUrl);

    // Path içerisinde gömülü takip parametrelerini de temizle.
    for (const key of [...url.searchParams.keys()]) {
      if (isTrackingParam(key)) {
        url.searchParams.delete(key);
      }
    }

    // Yalnızca temizlenmiş gelen parametreleri ekle.
    for (const [key, value] of incoming.searchParams.entries()) {
      if (
        key === "path" ||
        key === "action" ||
        isTrackingParam(key)
      ) {
        continue;
      }

      url.searchParams.set(key, value);
    }

    const upstream = await fetch(url.toString(), {
      headers
    });

    const text = await upstream.text();

    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = {
        raw: text.slice(0, 300),
        status: upstream.status
      };
    }

    return res.status(upstream.status).json(data);

  } catch (err) {
    console.error("AniHub API Error:", err);

    return res.status(500).json({
      error: err.message || "Sunucu hatası"
    });
  }
}
