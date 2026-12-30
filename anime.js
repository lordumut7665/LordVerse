
const params = new URLSearchParams(window.location.search);

const animeId = params.get("id") || "";
const animeSlug = params.get("slug") || "";
const animeTitle = params.get("title") || "Anime";
const posterKey = params.get("poster") || "";
const startEpisodeParam = params.get("episode") || "";
const startTimeParam = Number(params.get("time") || 0);

const HISTORY_KEY = "lordverse-history";

const API = "/api/anihub";

const dom = {
  title: document.getElementById("anime-title"),
  poster: document.getElementById("anime-poster"),
  episodeList: document.getElementById("episode-list"),
  episodesStatus: document.getElementById("episodes-status"),
  player: document.getElementById("player-container"),
  sizeBar: document.getElementById("player-size-bar"),
  status: document.getElementById("player-status"),
  subtitleBox: document.getElementById("subtitle-box"),
  subtitleInfo: document.getElementById("subtitle-info"),
  seasonBar: document.getElementById("season-bar")
};

let hlsInstance = null;
let currentEpisode = null;
let saveTimer = null;
let allSeasons = [];
let currentSeasonIndex = 0;
let playbackAttempt = 0;

function posterUrl(key) {
  if (!key) return "";
  return `https://cdn.anihub.com.tr/${String(key).replace(/^\/+/, "")}`;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function setStatus(message) {
  if (dom.status) dom.status.textContent = message;
}

function destroyPlayer() {
  playbackAttempt++;

  if (hlsInstance) {
    try {
      hlsInstance.destroy();
    } catch {}
    hlsInstance = null;
  }

  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }

  if (dom.player) {
    dom.player.innerHTML = "";
  }
}

function getHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveHistory(list) {
  try {
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify(list.slice(0, 30))
    );
  } catch {}
}

function upsertHistory(episodeNumber, timeSec) {
  const list = getHistory().filter(x => x.id !== animeId);

  saveHistory([{
    id: animeId,
    slug: animeSlug,
    title: animeTitle,
    posterKey,
    episode: episodeNumber,
    time: Math.floor(timeSec || 0),
    updatedAt: Date.now()
  }, ...list]);
}

function getSavedProgress(episodeNumber) {
  const entry = getHistory().find(
    x => x.id === animeId && Number(x.episode) === Number(episodeNumber)
  );

  return entry?.time || 0;
}

function normalizeEpisodes(raw) {
  return (raw || []).map((ep, index) => ({
    id: ep.id,
    number: ep.bolumNumarasi ?? ep.number ?? ep.displayNumber ?? index + 1,
    title: ep.baslik ?? ep.title ?? "Bölüm",
    isPlayable: ep.oynanabilir ?? ep.isPlayable ?? true
  }));
}

function extractEpisodesFromSeason(season) {
  if (!season || typeof season !== "object") return [];

  if (Array.isArray(season.episodes)) return season.episodes;
  if (Array.isArray(season.bolumler)) return season.bolumler;

  for (const key of Object.keys(season)) {
    const value = season[key];

    if (
      Array.isArray(value) &&
      value.length &&
      value[0] &&
      typeof value[0] === "object" &&
      ("id" in value[0] || "number" in value[0])
    ) {
      return value;
    }
  }

  return [];
}

async function fetchSeasonData() {
  if (!animeId) throw new Error("Anime ID bulunamadı.");

  const response = await fetch(
    `${API}?path=${encodeURIComponent(`/v1/animes/${animeId}/episodes`)}`
  );

  if (!response.ok) {
    throw new Error(`Bölüm listesi HTTP ${response.status}`);
  }

  const json = await response.json();

  if (json.success === false) {
    throw new Error(json.error?.message || "Bölümler alınamadı.");
  }

  const data = json.data || json.veri || json;

  if (Array.isArray(data.episodes) && data.episodes.length) {
    return [{
      label: "Bölümler",
      episodes: normalizeEpisodes(data.episodes)
    }];
  }

  const seasons =
    data.groupSeasonData?.seasons ||
    data.grupSezonVerileri?.sezonlar;

  if (Array.isArray(seasons) && seasons.length) {
    return seasons.map((season, index) => ({
      label:
        season.label ||
        season.etiket ||
        `Sezon ${season.order || index + 1}`,
      episodes: normalizeEpisodes(extractEpisodesFromSeason(season))
    }));
  }

  const flat = data.bolumler || data.episodes || [];

  return [{
    label: "Bölümler",
    episodes: normalizeEpisodes(flat)
  }];
}

async function fetchPlayback(episodeId) {
  const response = await fetch(
    `${API}?path=${encodeURIComponent(`/v1/episodes/${episodeId}/playback`)}`
  );

  if (!response.ok) {
    throw new Error(`Video bilgisi HTTP ${response.status}`);
  }

  const json = await response.json();

  if (json.success === false) {
    throw new Error(json.error?.message || "Video bilgisi alınamadı.");
  }

  return json.data || json.veri || json;
}

function makeProxyUrl(url) {
  return `${API}?action=stream&url=${encodeURIComponent(url)}`;
}

function renderSeasonBar() {
  if (!dom.seasonBar) return;

  if (allSeasons.length <= 1) {
    dom.seasonBar.hidden = true;
    dom.seasonBar.innerHTML = "";
    return;
  }

  dom.seasonBar.hidden = false;

  dom.seasonBar.innerHTML = allSeasons.map((season, index) => `
    <button
      type="button"
      class="season-btn${index === currentSeasonIndex ? " active" : ""}"
      data-index="${index}"
    >${escapeHTML(season.label)}</button>
  `).join("");
}

function renderEpisodes(episodes) {
  if (!dom.episodeList) return;

  dom.episodeList.innerHTML = "";

  if (!episodes.length) {
    dom.episodeList.innerHTML =
      '<p class="empty">Bu sezon için bölüm bulunamadı.</p>';

    if (dom.episodesStatus) {
      dom.episodesStatus.textContent = "";
    }

    return;
  }

  const fragment = document.createDocumentFragment();

  episodes.forEach(ep => {
    const button = document.createElement("button");

    button.type = "button";
    button.className = "episode-button";
    button.disabled = !ep.isPlayable;

    const saved = getSavedProgress(ep.number);

    const progress = saved
      ? `<span class="ep-progress">${Math.floor(saved / 60)}:${String(
          Math.floor(saved % 60)
        ).padStart(2, "0")}</span>`
      : "";

    button.innerHTML = `
      <span class="ep-num">${escapeHTML(ep.number)}.</span>
      ${escapeHTML(ep.title)}
      ${progress}
    `;

    button.addEventListener("click", () => {
      document.querySelectorAll(".episode-button")
        .forEach(item => item.classList.remove("active"));

      button.classList.add("active");

      playEpisode(ep);
    });

    fragment.appendChild(button);
  });

  dom.episodeList.appendChild(fragment);

  if (dom.episodesStatus) {
    dom.episodesStatus.textContent = `${episodes.length} bölüm`;
  }
}

function showSeason(index) {
  currentSeasonIndex = index;
  renderSeasonBar();
  renderEpisodes(allSeasons[index]?.episodes || []);
}

function selectJapaneseAudio(hls) {
  const tracks = hls.audioTracks || [];

  const japanese = tracks.find(track => {
    const language = (track.lang || "").toLowerCase();
    const name = (track.name || "").toLowerCase();

    return (
      language === "ja" ||
      language.startsWith("ja-") ||
      language === "jp" ||
      name.includes("japanese") ||
      name.includes("japon")
    );
  });

  if (japanese && hls.audioTrack !== japanese.id) {
    hls.audioTrack = japanese.id;
  }
}

function addSubtitles(video, subtitles) {
  if (!Array.isArray(subtitles) || !subtitles.length) {
    if (dom.subtitleBox) dom.subtitleBox.hidden = true;
    return;
  }

  const trSubtitle =
    subtitles.find(item =>
      (item.language || "").toLowerCase().startsWith("tr")
    ) ||
    subtitles.find(item =>
      (item.label || "").toLowerCase().includes("türk")
    ) ||
    subtitles[0];

  const subtitleUrl = trSubtitle?.url || trSubtitle?.src;

  if (!subtitleUrl) {
    if (dom.subtitleBox) dom.subtitleBox.hidden = true;
    return;
  }

  const track = document.createElement("track");

  track.kind = "subtitles";
  track.label = trSubtitle.label || "Türkçe";
  track.srclang = trSubtitle.language || "tr";
  track.src = makeProxyUrl(subtitleUrl);
  track.default = true;

  video.appendChild(track);

  if (dom.subtitleBox) dom.subtitleBox.hidden = false;

  if (dom.subtitleInfo) {
    dom.subtitleInfo.textContent =
      `${trSubtitle.label || "Türkçe"} altyazı`;
  }

  video.addEventListener("loadeddata", () => {
    if (video.textTracks?.length) {
      video.textTracks[0].mode = "showing";
    }
  }, { once: true });
}

function attachVideo(streamUrl, subtitles, startAt = 0) {
  destroyPlayer();

  const attemptId = playbackAttempt;

  const video = document.createElement("video");

  video.controls = true;
  video.autoplay = true;
  video.playsInline = true;
  video.preload = "auto";
  video.style.width = "100%";
  video.style.height = "100%";
  video.style.display = "block";
  video.style.background = "#000";
  video.style.objectFit = "contain";

  dom.player.innerHTML = "";
  dom.player.appendChild(video);

  addSubtitles(video, subtitles);

  const isHls = /\.m3u8(?:$|\?)/i.test(streamUrl);

  function saveProgress() {
    if (!currentEpisode) return;
    upsertHistory(currentEpisode.number, video.currentTime);
  }

  video.addEventListener("timeupdate", () => {
    if (saveTimer) return;

    saveTimer = setTimeout(() => {
      saveTimer = null;
      saveProgress();
    }, 3000);
  });

  video.addEventListener("pause", saveProgress);
  video.addEventListener("ended", saveProgress);

  function startPlayback() {
    video.play().catch(() => {
      setStatus("Oynatmak için video üzerindeki oynat tuşuna bas.");
    });
  }

  function setStartTime() {
    if (startAt > 0) {
      try {
        video.currentTime = startAt;
      } catch {}
    }

    startPlayback();
  }

  if (isHls && window.Hls && window.Hls.isSupported()) {
    let usingProxy = false;

    function loadHls(source, proxyMode = false) {
      if (attemptId !== playbackAttempt) return;

      if (hlsInstance) {
        try {
          hlsInstance.destroy();
        } catch {}
      }

      usingProxy = proxyMode;

      const hls = new window.Hls({
        enableWorker: true,
        lowLatencyMode: false,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        manifestLoadingTimeOut: 20000,
        levelLoadingTimeOut: 20000,
        fragLoadingTimeOut: 30000,
        startLevel: -1
      });

      hlsInstance = hls;

      hls.attachMedia(video);

      hls.on(window.Hls.Events.MEDIA_ATTACHED, () => {
        hls.loadSource(source);
      });

      hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        if (attemptId !== playbackAttempt) return;

        selectJapaneseAudio(hls);

        if (startAt > 0) {
          try {
            video.currentTime = startAt;
          } catch {}
        }

        startPlayback();
        setStatus("Video hazır.");
      });

      hls.on(window.Hls.Events.AUDIO_TRACKS_UPDATED, () => {
        selectJapaneseAudio(hls);
      });

      hls.on(window.Hls.Events.ERROR, (_, data) => {
        if (!data.fatal || attemptId !== playbackAttempt) return;

        if (!usingProxy) {
          setStatus("Alternatif video bağlantısı deneniyor...");

          loadHls(makeProxyUrl(streamUrl), true);
          return;
        }

        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
          setStatus("Video bağlantısı kurulamadı. Tekrar deneniyor...");
          hls.startLoad();
          return;
        }

        if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
          setStatus("Video biçimi onarılıyor...");
          hls.recoverMediaError();
          return;
        }

        setStatus("Video oynatılamadı. Akış bağlantısını kontrol et.");
      });
    }

    loadHls(streamUrl);

  } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
    video.src = streamUrl;
    video.addEventListener("loadedmetadata", setStartTime, { once: true });

    video.addEventListener("error", () => {
      video.src = makeProxyUrl(streamUrl);
      video.load();
    }, { once: true });

  } else {
    video.src = streamUrl;

    video.addEventListener("loadedmetadata", setStartTime, {
      once: true
    });
  }

  video.addEventListener("error", () => {
    if (attemptId !== playbackAttempt) return;

    if (video.error) {
      setStatus(
        `Video hatası: ${video.error.message || "Video oynatılamadı."}`
      );
    }
  });
}

async function playEpisode(ep, startAt = 0) {
  if (!dom.player || !ep?.id) return;

  destroyPlayer();

  currentEpisode = ep;

  setStatus(`${ep.number}. bölüm hazırlanıyor...`);

  dom.player.innerHTML =
    '<p class="player-placeholder">Video hazırlanıyor...</p>';

  try {
    const playback = await fetchPlayback(ep.id);

    const streamUrl =
      playback.masterPlaylistUrl ||
      playback.streamUrl ||
      playback.playlistUrl ||
      playback.url ||
      playback.sources?.find(source => source.url)?.url ||
      "";

    if (!streamUrl) {
      throw new Error("Video bağlantısı bulunamadı.");
    }

    const subtitles =
      playback.subtitles ||
      playback.altyazilar ||
      playback.tracks ||
      [];

    const savedTime =
      startAt > 0 ? startAt : getSavedProgress(ep.number);

    attachVideo(streamUrl, subtitles, savedTime);

    upsertHistory(ep.number, savedTime);

    setStatus(`${animeTitle} — ${ep.number}. bölüm`);

  } catch (error) {
    dom.player.innerHTML = `
      <p class="player-placeholder" style="color:#ef4444">
        ${escapeHTML(error.message)}
      </p>
    `;

    setStatus(`Hata: ${error.message}`);
  }
}

async function init() {
  if (dom.title) {
    dom.title.textContent = animeTitle;
  }

  if (dom.poster) {
    dom.poster.src = posterUrl(posterKey);
    dom.poster.onerror = function() {
      this.onerror = null;
      this.style.display = "none";
    };
  }

  document.title = `${animeTitle} — LordVerse`;

  if (dom.seasonBar) {
    dom.seasonBar.addEventListener("click", event => {
      const button = event.target.closest(".season-btn");

      if (!button) return;

      showSeason(Number(button.dataset.index));
    });
  }

  try {
    setStatus("Bölümler yükleniyor...");

    allSeasons = await fetchSeasonData();

    showSeason(0);

    setStatus("");

    if (startEpisodeParam) {
      const episodeNumber = Number(startEpisodeParam);

      for (let index = 0; index < allSeasons.length; index++) {
        const episode = allSeasons[index].episodes.find(
          item => Number(item.number) === episodeNumber
        );

        if (episode) {
          showSeason(index);

          const buttons = document.querySelectorAll(".episode-button");
          const selectedIndex = allSeasons[index].episodes.indexOf(episode);

          buttons[selectedIndex]?.classList.add("active");

          playEpisode(episode, startTimeParam || 0);
          break;
        }
      }
    }

  } catch (error) {
    if (dom.episodeList) {
      dom.episodeList.innerHTML = `
        <p class="empty">
          Bölümler yüklenemedi: ${escapeHTML(error.message)}
        </p>
      `;
    }

    setStatus(error.message);
  }
}

window.addEventListener("beforeunload", () => {
  if (currentEpisode) {
    const video = dom.player?.querySelector("video");

    if (video) {
      upsertHistory(currentEpisode.number, video.currentTime);
    }
  }

  if (hlsInstance) {
    try {
      hlsInstance.destroy();
    } catch {}
  }
});

init();
