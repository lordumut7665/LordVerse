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

function apiUrl(query) {
  return `${API_ENDPOINT}?${new URLSearchParams(query)}`;
}

function streamProxyUrl(url) {
  return apiUrl({
    action: "stream",
    url
  });
}

function posterUrl(url) {
  if (!url) return "";

  if (/^https?:\/\//i.test(url)) {
    return url;
  }

  return `https://anihub.com.tr${url.startsWith("/") ? "" : "/"}${url}`;
}

async function apiFetch(query, options = {}) {
  const response = await fetch(apiUrl(query), options);

  if (!response.ok) {
    throw new Error(`API hatası: ${response.status}`);
  }

  return response.json();
}

function setStatus(message) {
  if (dom.playerStatus) {
    dom.playerStatus.textContent = message;
  }
}

function normalizeEpisodes(items) {
  if (!Array.isArray(items)) return [];

  return items.map((item, index) => ({
    ...item,
    id: item.id || item.episodeId || item._id || "",
    number: item.number ?? item.episode ?? item.episodeNumber ?? index + 1,
    title: item.title || item.name || `Bölüm ${index + 1}`,
    playable: item.playable !== false && item.isPlayable !== false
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
  if (!animeId) {
    throw new Error("Anime ID bulunamadı.");
  }

  const response = await apiFetch({
    path: `/v1/animes/${encodeURIComponent(animeId)}/episodes`
  });

  const data = response?.data || response;

  seasons = Array.isArray(data?.seasons)
    ? data.seasons
    : [];

  if (!seasons.length) {
    episodes = normalizeEpisodes(
      extractEpisodesFromSeason(data)
    );
  } else {
    episodes = normalizeEpisodes(
      extractEpisodesFromSeason(seasons[0])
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
    <button
      class="season-button ${index === 0 ? "active" : ""}"
      data-season="${index}">
      ${escapeHTML(season.title || season.name || `Sezon ${index + 1}`)}
    </button>
  `).join("");

  dom.seasonBar.querySelectorAll("[data-season]").forEach(button => {
    button.addEventListener("click", async () => {
      const index = Number(button.dataset.season);
      const season = seasons[index];

      dom.seasonBar.querySelectorAll("button").forEach(item => {
        item.classList.remove("active");
      });

      button.classList.add("active");

      episodes = normalizeEpisodes(
        extractEpisodesFromSeason(season)
      );

      currentEpisodeIndex = 0;

      renderEpisodes();

      if (episodes.length) {
        await playEpisode(0);
      }
    });
  });
}

function renderEpisodes() {
  if (!dom.episodeList) return;

  if (dom.episodeCount) {
    dom.episodeCount.textContent = `${episodes.length} Bölüm`;
  }

  dom.episodeList.innerHTML = episodes.map((episode, index) => `
    <button
      class="episode-button ${index === currentEpisodeIndex ? "active" : ""}"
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
      apiUrl({
        action: "token",
        key
      }),
      {
        method: "POST"
      }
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

  currentSubtitle = null;

  if (dom.subtitleBox) {
    dom.subtitleBox.innerHTML = "";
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
    const playbackResponse = await fetchPlayback(episode);

    // AniHub yanıtı: { success: true, data: {...} }
    const playback = playbackResponse?.data || playbackResponse;

    if (playbackResponse?.success === false) {
      throw new Error(
        playbackResponse?.error?.message || "Video bilgisi alınamadı."
      );
    }

    if (playback.status && playback.status !== "ready") {
      throw new Error("Video henüz hazır değil.");
    }

    const tokenKey =
      playback.tokenKey ||
      playback.key ||
      playback.masterPlaylistKey;

    if (tokenKey) {
      await fetchToken(tokenKey);
    }

    // Gerçek AniHub video adresi masterPlaylistUrl alanında geliyor.
    const streamUrl =
      playback.masterPlaylistUrl ||
      playback.url ||
      playback.streamUrl ||
      playback.sources?.[0]?.url ||
      playback.sources?.[0]?.file;

    if (!streamUrl) {
      console.error("Playback yanıtı:", playbackResponse);
      throw new Error("Video bağlantısı bulunamadı.");
    }

    if (!dom.player) {
      throw new Error("Video oynatıcı HTML içinde bulunamadı.");
    }

    const finalUrl = streamProxyUrl(streamUrl);

    if (window.Hls && window.Hls.isSupported()) {
      currentHls = new window.Hls({
        enableWorker: true
      });

      currentHls.loadSource(finalUrl);
      currentHls.attachMedia(dom.player);

      currentHls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        dom.player.play().catch(error => {
          console.warn("Otomatik oynatma engellendi:", error);
          setStatus("Oynatmak için videoya dokun.");
        });

        if (startTime > 0 && index === 0) {
          dom.player.currentTime = startTime;
        }
      });

      currentHls.on(window.Hls.Events.ERROR, (_, data) => {
        if (data.fatal) {
          console.error("HLS hatası:", data);
          setStatus("Video oynatılamadı. Bağlantıyı kontrol et.");
        }
      });

    } else if (dom.player.canPlayType("application/vnd.apple.mpegurl")) {
      dom.player.src = finalUrl;

      dom.player.addEventListener("loadedmetadata", function onLoaded() {
        dom.player.removeEventListener("loadedmetadata", onLoaded);

        if (startTime > 0 && index === 0) {
          dom.player.currentTime = startTime;
        }

        dom.player.play().catch(() => {
          setStatus("Oynatmak için videoya dokun.");
        });
      });

    } else {
      throw new Error("Bu tarayıcı HLS video oynatmayı desteklemiyor.");
    }

    if (dom.subtitleInfo) {
      const subtitles = Array.isArray(playback.subtitles)
        ? playback.subtitles
        : [];

      const turkishSubtitle = subtitles.find(sub =>
        String(sub.language || "").toLowerCase() === "tr"
      );

      dom.subtitleInfo.textContent = turkishSubtitle
        ? "Türkçe altyazı mevcut"
        : "Altyazı bulunamadı";
    }

    if (dom.episodesStatus) {
      dom.episodesStatus.textContent = "";
    }

    setStatus("Video hazırlanıyor...");

  } catch (error) {
    console.error("Bölüm oynatma hatası:", error);
    setStatus(error.message || "Bölüm yüklenemedi.");
  }
}

if (dom.title) {
  dom.title.textContent = animeTitle;
}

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
  console.error("Anime yükleme hatası:", error);

  if (dom.episodesStatus) {
    dom.episodesStatus.textContent = error.message;
  }

  setStatus(error.message || "Anime yüklenemedi.");
});
