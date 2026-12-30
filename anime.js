
const API_BASE = "https://lordverse-anime.vercel.app";
const API_ENDPOINT = `${API_BASE}/api/anihub`;
const params = new URLSearchParams(window.location.search);

const animeId = params.get("id") || "";
const animeSlug = params.get("slug") || "";
const animeTitle = params.get("title") || "Anime";
const posterKey = params.get("poster") || "";
const startEpisode = params.get("episode") || "";
const startTime = Number(params.get("time") || 0);

const dom = {
  title: document.getElementById("anime-title"),
  poster: document.getElementById("anime-poster"),
  episodeList: document.getElementById("episode-list"),
  episodeCount: document.getElementById("episode-count"),
  seasonBar: document.getElementById("season-bar"),
  episodesStatus: document.getElementById("episodes-status"),
  player: document.getElementById("player"),
  playerContainer: document.getElementById("player-container"),
  playerStatus: document.getElementById("player-status"),
  subtitleBox: document.getElementById("subtitle-box"),
  subtitleInfo: document.getElementById("subtitle-info"),
  prevButton: document.getElementById("prev-episode"),
  nextButton: document.getElementById("next-episode"),
  autoNext: document.getElementById("auto-next"),
  fullscreen: document.getElementById("fullscreen-btn")
};

let seasons = [];
let episodes = [];
let currentEpisodeIndex = 0;
let currentHls = null;
let currentSubtitle = null;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function apiUrl(params) {
  return `${API_ENDPOINT}?${new URLSearchParams(params)}`;
}

function streamProxyUrl(url) {
  return apiUrl({
    action: "stream",
    url
  });
}

function posterUrl(url) {
  if (!url) return "";
  if (/^https?:\/\//i.test(url)) return url;
  return `https://anihub.com.tr${url.startsWith("/") ? "" : "/"}${url}`;
}

async function apiFetch(params, options = {}) {
  const response = await fetch(apiUrl(params), options);
  if (!response.ok) {
    throw new Error(`API hatası: ${response.status}`);
  }
  return response.json();
}

function setStatus(message) {
  if (dom.playerStatus) dom.playerStatus.textContent = message;
}

function normalizeEpisodes(items) {
  if (!Array.isArray(items)) return [];

  return items.map((item, index) => ({
    ...item,
    id: item.id || item.episodeId || item._id || "",
    number: item.number ?? item.episode ?? item.episodeNumber ?? index + 1,
    title: item.title || item.name || `Bölüm ${index + 1}`,
    playable: item.playable !== false
  }));
}

function extractEpisodesFromSeason(data) {
  if (Array.isArray(data)) return data;

  const possible = [
    data?.episodes,
    data?.items,
    data?.results,
    data?.data?.episodes,
    data?.data?.items,
    data?.season?.episodes
  ];

  return possible.find(Array.isArray) || [];
}

async function fetchSeasonData() {
  if (!animeId) throw new Error("Anime ID bulunamadı.");

  const data = await apiFetch({
    path: `/v1/animes/${encodeURIComponent(animeId)}/episodes`
  });

  seasons = Array.isArray(data?.seasons) ? data.seasons : [];

  if (!seasons.length) {
    const found = extractEpisodesFromSeason(data);
    episodes = normalizeEpisodes(found);
  } else {
    const firstSeason = seasons[0];
    episodes = normalizeEpisodes(
      extractEpisodesFromSeason(firstSeason)
    );
  }

  renderSeasons();
  renderEpisodes();

  if (!episodes.length) {
    throw new Error("Bu anime için bölüm bulunamadı.");
  }

  const requested = episodes.findIndex(ep =>
    String(ep.number) === String(startEpisode)
  );

  currentEpisodeIndex = requested >= 0 ? requested : 0;
  await playEpisode(currentEpisodeIndex);
}

function renderSeasons() {
  if (!dom.seasonBar) return;

  if (!seasons.length) {
    dom.seasonBar.innerHTML = "";
    return;
  }

  dom.seasonBar.innerHTML = seasons.map((season, index) => `
    <button class="season-button ${index === 0 ? "active" : ""}"
      data-season="${index}">
      ${escapeHTML(season.title || season.name || `Sezon ${index + 1}`)}
    </button>
  `).join("");

  dom.seasonBar.querySelectorAll("[data-season]").forEach(button => {
    button.addEventListener("click", async () => {
      const index = Number(button.dataset.season);
      const season = seasons[index];

      dom.seasonBar.querySelectorAll("button").forEach(item =>
        item.classList.remove("active")
      );
      button.classList.add("active");

      episodes = normalizeEpisodes(
        extractEpisodesFromSeason(season)
      );

      currentEpisodeIndex = 0;
      renderEpisodes();

      if (episodes.length) await playEpisode(0);
    });
  });
}

function renderEpisodes() {
  if (!dom.episodeList) return;

  if (dom.episodeCount) {
    dom.episodeCount.textContent = `${episodes.length} Bölüm`;
  }

  dom.episodeList.innerHTML = episodes.map((episode, index) => `
    <button class="episode-button ${index === currentEpisodeIndex ? "active" : ""}"
      data-episode="${index}">
      <span>${escapeHTML(episode.number)}</span>
      <span>${escapeHTML(episode.title)}</span>
    </button>
  `).join("");

  dom.episodeList.querySelectorAll("[data-episode]").forEach(button => {
    button.addEventListener("click", () => {
      playEpisode(Number(button.dataset.episode));
    });
  });
}

async function fetchPlayback(episode) {
  return apiFetch({
    path: `/v1/episodes/${encodeURIComponent(episode.id)}/playback`
  });
}

async function fetchToken(key) {
  if (!key) return null;

  try {
    const response = await fetch(
      apiUrl({ action: "token", key }),
      { method: "POST" }
    );

    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.warn("Token alınamadı:", error);
    return null;
  }
}

function stopPlayer() {
  if (currentHls) {
    currentHls.destroy();
    currentHls = null;
  }

  if (dom.player) {
    dom.player.pause();
    dom.player.removeAttribute("src");
    dom.player.load();
  }
}

async function playEpisode(index) {
  if (index < 0 || index >= episodes.length) return;

  const episode = episodes[index];
  if (!episode.id) {
    setStatus("Bölüm kimliği bulunamadı.");
    return;
  }

  currentEpisodeIndex = index;
  renderEpisodes();
  stopPlayer();

  setStatus("Bölüm yükleniyor...");

  try {
    const playback = await fetchPlayback(episode);

    const tokenKey = playback?.tokenKey || playback?.key;
    if (tokenKey) await fetchToken(tokenKey);

    const streamUrl =
      playback?.url ||
      playback?.streamUrl ||
      playback?.sources?.[0]?.url ||
      playback?.sources?.[0]?.file;

    if (!streamUrl) {
      throw new Error("Video bağlantısı bulunamadı.");
    }

    const finalUrl = streamProxyUrl(streamUrl);

    if (window.Hls && Hls.isSupported()) {
      currentHls = new Hls();
      currentHls.loadSource(finalUrl);
      currentHls.attachMedia(dom.player);

      currentHls.on(Hls.Events.MANIFEST_PARSED, () => {
        dom.player.play().catch(() => {});
        setStatus("");
      });

      currentHls.on(Hls.Events.ERROR, (_, data) => {
        if (data.fatal) {
          setStatus("Video oynatılamadı.");
        }
      });
    } else {
      dom.player.src = finalUrl;
      dom.player.play().catch(() => {});
      setStatus("");
    }
  } catch (error) {
    console.error(error);
    setStatus(error.message || "Bölüm yüklenemedi.");
  }
}

if (dom.title) dom.title.textContent = animeTitle;

if (dom.poster && posterKey) {
  dom.poster.src = posterUrl(posterKey);
}

if (dom.prevButton) {
  dom.prevButton.addEventListener("click", () => {
    playEpisode(currentEpisodeIndex - 1);
  });
}

if (dom.nextButton) {
  dom.nextButton.addEventListener("click", () => {
    playEpisode(currentEpisodeIndex + 1);
  });
}

if (dom.autoNext && dom.player) {
  dom.player.addEventListener("ended", () => {
    if (dom.autoNext.checked) {
      playEpisode(currentEpisodeIndex + 1);
    }
  });
}

if (dom.fullscreen && dom.playerContainer) {
  dom.fullscreen.addEventListener("click", () => {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      dom.playerContainer.requestFullscreen?.();
    }
  });
}

fetchSeasonData().catch(error => {
  console.error(error);
  if (dom.episodesStatus) {
    dom.episodesStatus.textContent = error.message;
  }
});
