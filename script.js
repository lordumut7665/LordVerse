
const API_BASE = "";
const API_ENDPOINT = `${API_BASE}/api/anihub`;
const ANILIST_API = "https://graphql.anilist.co";

const row = document.getElementById("anime-row");
const sectionTitle = document.getElementById("section-title");
const searchForm = document.getElementById("search-form");
const searchInput = document.getElementById("search-input");
const loadMoreBtn = document.getElementById("load-more");
const historySection = document.getElementById("history-section");
const historyRow = document.getElementById("history-row");
const navAccount = document.getElementById("nav-account");

const HISTORY_KEY = "lordverse-history";

let nextCursor = null;
let currentQuery = "";
let isLoading = false;

const posterFallbackCache = {};
const posterRequests = {};
const aniListCache = {};
const aniListRequests = {};

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function posterUrl(key) {
  if (!key) return "";
  const value = String(key).trim();

  if (/^https?:\/\//i.test(value)) return value;

  return `https://cdn.anihub.com.tr/${value.replace(/^\/+/, "")}`;
}

function getPosterKey(data) {
  if (!data || typeof data !== "object") return "";

  const keys = [
    data.posterKey,
    data.poster,
    data.posterUrl,
    data.image,
    data.imageUrl,
    data.cover,
    data.coverUrl,
    data.thumbnail,
    data.poster?.url,
    data.coverImage?.large
  ];

  for (const key of keys) {
    if (typeof key === "string" && key.trim()) return key.trim();
  }

  return "";
}

function placeholderDataUri(text) {
  const initial =
    (text || "?").trim().charAt(0).toUpperCase() || "?";

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="300" height="450">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#7c3aed"/>
          <stop offset="1" stop-color="#2563eb"/>
        </linearGradient>
      </defs>
      <rect width="300" height="450" fill="url(#g)"/>
      <text x="50%" y="50%" font-family="Arial"
        font-size="160" font-weight="900" fill="#fff"
        text-anchor="middle" dominant-baseline="central">${escapeHTML(initial)}</text>
    </svg>`;

  return "data:image/svg+xml;base64," +
    btoa(unescape(encodeURIComponent(svg)));
}

async function fetchAniListPoster(title) {
  const name = String(title || "").trim();
  if (!name) return null;

  const cacheKey = name.toLowerCase();

  if (aniListCache[cacheKey] !== undefined) {
    return aniListCache[cacheKey];
  }

  if (aniListRequests[cacheKey]) {
    return aniListRequests[cacheKey];
  }

  aniListRequests[cacheKey] = (async () => {
    try {
      const query = `
        query ($search: String) {
          Media(search: $search, type: ANIME) {
            coverImage {
              extraLarge
              large
            }
          }
        }
      `;

      const response = await fetch(ANILIST_API, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify({
          query,
          variables: { search: name }
        })
      });

      if (!response.ok) throw new Error(`AniList HTTP ${response.status}`);

      const json = await response.json();
      const cover = json?.data?.Media?.coverImage;

      const image = cover?.extraLarge || cover?.large || null;
      aniListCache[cacheKey] = image;

      return image;
    } catch (error) {
      console.warn("AniList görsel araması başarısız:", name, error);
      aniListCache[cacheKey] = null;
      return null;
    } finally {
      delete aniListRequests[cacheKey];
    }
  })();

  return aniListRequests[cacheKey];
}

async function fetchPosterFallback(id) {
  if (!id) return null;

  if (posterFallbackCache[id] !== undefined) {
    return posterFallbackCache[id];
  }

  if (posterRequests[id]) return posterRequests[id];

  posterRequests[id] = (async () => {
    try {
      const params = new URLSearchParams({
        path: `/v1/animes/${id}`
      });

      const response = await fetch(`${API_ENDPOINT}?${params}`);

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const json = await response.json();
      const data = json?.veri || json?.data || json;

      const key =
        getPosterKey(data) ||
        getPosterKey(data?.anime) ||
        getPosterKey(data?.item);

      posterFallbackCache[id] = key || null;
      return key || null;
    } catch (error) {
      console.warn("AniHub poster isteği başarısız:", id, error);
      posterFallbackCache[id] = null;
      return null;
    } finally {
      delete posterRequests[id];
    }
  })();

  return posterRequests[id];
}

window.__posterError = async function(img) {
  if (!img || img.dataset.fallbackTried === "true") return;

  img.dataset.fallbackTried = "true";
  img.onerror = null;

  const id = img.dataset.id;
  const title = img.dataset.title || "";

  // Önce AniHub'dan tekrar poster ara.
  if (id) {
    const key = await fetchPosterFallback(id);

    if (key) {
      img.onerror = () => {
        img.onerror = null;
        useAniListPoster(img, title);
      };

      img.src = posterUrl(key);
      return;
    }
  }

  // AniHub bulamazsa AniList.
  await useAniListPoster(img, title);
};

async function useAniListPoster(img, title) {
  const image = await fetchAniListPoster(title);

  if (image) {
    img.onerror = () => {
      img.onerror = null;
      img.src = placeholderDataUri(title);
    };

    img.src = image;
  } else {
    img.onerror = null;
    img.src = placeholderDataUri(title);
  }
}

function createCard(item, opts = {}) {
  const id = item.id || item.animeId || "";
  const title = item.title || item.name || "İsimsiz Anime";
  const slug = item.slug || "";
  const posterKey = getPosterKey(item);

  const base =
    `anime.html?id=${encodeURIComponent(id)}` +
    `&slug=${encodeURIComponent(slug)}` +
    `&title=${encodeURIComponent(title)}` +
    `&poster=${encodeURIComponent(posterKey)}`;

  const href = opts.history
    ? `${base}&episode=${encodeURIComponent(item.episode || "")}` +
      `&time=${encodeURIComponent(item.time || 0)}`
    : base;

  const badges = [];

  if (item.hasTurkishDub) {
    badges.push('<span class="badge dub">Dublaj</span>');
  }

  const quality = qualityBadge(item.videoQuality);
  if (quality) badges.push(quality);

  if (item.year) {
    badges.push(`<span class="badge">${escapeHTML(item.year)}</span>`);
  }

  if (opts.progress) {
    badges.push(`<span class="badge progress">${escapeHTML(opts.progress)}</span>`);
  }

  const imgSrc = posterUrl(posterKey) || placeholderDataUri(title);

  return `
    <a class="anime-card" href="${href}">
      <div class="poster-wrap">
        <img
          src="${escapeHTML(imgSrc)}"
          alt="${escapeHTML(title)}"
          loading="lazy"
          data-id="${escapeHTML(id)}"
          data-title="${escapeHTML(title)}"
          data-fallback-tried="${posterKey ? "false" : "true"}"
          onerror="window.__posterError(this)"
        >
      </div>
      <div class="card-info">
        <div class="card-title">${escapeHTML(title)}</div>
        <div class="card-meta">${badges.join("")}</div>
      </div>
    </a>
  `;
}

function qualityBadge(q) {
  if (!q) return "";

  const lq = String(q).toLowerCase();

  if (lq.includes("ultra") || lq.includes("4k") || lq.includes("2160")) {
    return '<span class="badge uhd">4K</span>';
  }

  if (lq.includes("hd-plus") || lq.includes("hd+")) {
    return '<span class="badge hdp">HD+</span>';
  }

  if (lq.includes("hd")) return '<span class="badge hd">HD</span>';

  return `<span class="badge">${escapeHTML(lq.toUpperCase())}</span>`;
}

function getHistory() {
  try {
    const data = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function formatTime(sec) {
  if (!sec || sec < 0) return "";

  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);

  return `${m}:${String(s).padStart(2, "0")}`;
}

function renderHistory() {
  if (!historySection || !historyRow) return;

  const list = getHistory();

  if (!list.length) {
    historySection.hidden = true;
    return;
  }

  historySection.hidden = false;

  historyRow.innerHTML = list.map(item => {
    const prog = item.episode
      ? `${item.episode}. Bölüm${item.time ? " • " + formatTime(item.time) : ""}`
      : "";

    return createCard({
      id: item.id,
      slug: item.slug,
      title: item.title,
      posterKey: item.posterKey,
      poster: item.poster,
      image: item.image,
      hasTurkishDub: item.hasTurkishDub,
      videoQuality: item.videoQuality,
      year: item.year,
      episode: item.episode,
      time: item.time
    }, {
      progress: prog,
      history: true
    });
  }).join("");

  startMissingPosterFallbacks(historyRow);
}

function startMissingPosterFallbacks(container) {
  container.querySelectorAll("img[data-fallback-tried='true']").forEach(img => {
    if (!img.dataset.id || img.src.startsWith("data:")) {
      window.__posterError(img);
    }
  });
}

async function fetchAnimes({ query = "", cursor = "" } = {}) {
  const params = new URLSearchParams({ path: "/v1/animes" });

  if (query) params.set("q", query);
  if (cursor) params.set("cursor", cursor);

  const response = await fetch(`${API_ENDPOINT}?${params}`);

  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  return response.json();
}

async function loadAnimes({ reset = false } = {}) {
  if (isLoading || !row) return;

  isLoading = true;

  if (reset) {
    nextCursor = null;
    row.innerHTML = '<p class="loading">Animeler yükleniyor...</p>';
  }

  try {
    const json = await fetchAnimes({
      query: currentQuery,
      cursor: nextCursor || ""
    });

    const data = json?.data || json?.veri || {};

    const items = Array.isArray(data)
      ? data
      : data.items || data.animes || data.results || [];

    if (!Array.isArray(items)) {
      throw new Error("Anime listesi beklenen formatta değil.");
    }

    if (reset) row.innerHTML = "";

    if (!items.length && reset) {
      row.innerHTML = '<p class="empty">Sonuç bulunamadı.</p>';
      if (loadMoreBtn) loadMoreBtn.hidden = true;
      return;
    }

    row.insertAdjacentHTML("beforeend", items.map(item => createCard(item)).join(""));

    // AniHub poster bilgisi olmayan kartlar için AniList yedeğini başlat.
    row.querySelectorAll("img[data-fallback-tried='true']").forEach(img => {
      if (img.dataset.id) window.__posterError(img);
    });

    nextCursor =
      data.nextCursor ||
      data.next_cursor ||
      data.cursor?.next ||
      null;

    if (loadMoreBtn) loadMoreBtn.hidden = !nextCursor;

  } catch (error) {
    console.error("Anime yükleme hatası:", error);

    if (reset) {
      row.innerHTML = `<p class="empty">Animeler yüklenemedi: ${escapeHTML(error.message)}</p>`;
    }

    if (loadMoreBtn) loadMoreBtn.hidden = true;

  } finally {
    isLoading = false;
  }
}

function renderNavAccount() {
  if (!navAccount) return;

  try {
    const user = JSON.parse(localStorage.getItem("lv:user") || "null");

    if (user) {
      const initial = (user.name || "?").charAt(0).toUpperCase();

      const picture = user.picture
        ? `<img class="avatar sm" src="${escapeHTML(user.picture)}" alt="">`
        : `<span class="avatar sm">${escapeHTML(initial)}</span>`;

      navAccount.innerHTML = `
        <a href="account.html" class="account-chip">
          ${picture}
          <span class="account-name">${escapeHTML(user.name || "Hesap")}</span>
        </a>
      `;
    } else {
      navAccount.innerHTML = '<a href="account.html" class="login-link">Giriş</a>';
    }
  } catch {
    navAccount.innerHTML = '<a href="account.html" class="login-link">Giriş</a>';
  }
}

if (searchForm) {
  searchForm.addEventListener("submit", event => {
    event.preventDefault();

    currentQuery = searchInput ? searchInput.value.trim() : "";

    if (sectionTitle) {
      sectionTitle.textContent = currentQuery
        ? `"${currentQuery}" için sonuçlar`
        : "Popüler Animeler";
    }

    loadAnimes({ reset: true });
  });
}

if (loadMoreBtn) {
  loadMoreBtn.addEventListener("click", () => {
    loadAnimes({ reset: false });
  });
}

renderNavAccount();
renderHistory();
loadAnimes({ reset: true });

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    renderNavAccount();
    renderHistory();
  }
});
