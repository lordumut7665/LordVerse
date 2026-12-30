const params = new URLSearchParams(window.location.search);
const animeId = params.get("id") || "";
const animeSlug = params.get("slug") || "";
const animeTitle = params.get("title") || "Anime";
const posterKey = params.get("poster") || "";
const startEpisodeParam = params.get("episode") || "";
const startTimeParam = Number(params.get("time") || 0);

const HISTORY_KEY = "lordverse-history";
const dom = {
  title: document.getElementById("anime-title"),
  poster: document.getElementById("anime-poster"),
  episodeList: document.getElementById("episode-list"),
  episodesStatus: document.getElementById("episodes-status"),
  episodeCount: document.getElementById("episode-count"),
  player: document.getElementById("player-container"),
  sizeBar: document.getElementById("player-size-bar"),
  ratioBar: document.getElementById("player-ratio-bar"),
  status: document.getElementById("player-status"),
  subtitleBox: document.getElementById("subtitle-box"),
  subtitleInfo: document.getElementById("subtitle-info"),
  seasonBar: document.getElementById("season-bar"),
  prev: document.getElementById("prev-episode"),
  next: document.getElementById("next-episode"),
  autoNext: document.getElementById("auto-next"),
  fullscreen: document.getElementById("fullscreen-btn"),
  commentForm: document.getElementById("comment-form"),
  commentInput: document.getElementById("comment-input"),
  commentList: document.getElementById("comment-list"),
  commentsFab: document.getElementById("comments-fab"),
  commentsCount: document.getElementById("comments-count"),
  commentsModal: document.getElementById("comments-modal"),
  commentsBackdrop: document.getElementById("comments-backdrop"),
  commentsClose: document.getElementById("comments-close"),
  commentsModalCount: document.getElementById("comments-modal-count")
};
let hlsInstance = null;
let currentEpisode = null;
let saveTimer = null;
let allSeasons = [];
let currentSeasonIndex = 0;
let currentSize = "normal";
let currentRatio = "16/9";
let isChangingEpisode = false;
let commentsLoaded = false;

function posterUrl(key) {
  if (!key) return "";
  return `https://cdn.anihub.com.tr/${String(key).replace(/^\//, "")}`;
}

function setStatus(message) {
  if (dom.status) dom.status.textContent = message;
}

function destroyPlayer() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }

  if (hlsInstance) {
    try {
      hlsInstance.destroy();
    } catch {}
    hlsInstance = null;
  }

  if (dom.player) dom.player.innerHTML = "";
  if (dom.subtitleBox) dom.subtitleBox.hidden = true;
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
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {}
}

function upsertHistory(episodeNumber, timeSec) {
  const list = getHistory().filter(x => x.id !== animeId);

  saveHistory([
    {
      id: animeId,
      slug: animeSlug,
      title: animeTitle,
      posterKey,
      episode: episodeNumber,
      time: Math.floor(timeSec || 0),
      updatedAt: Date.now()
    },
    ...list
  ]);
}

function getSavedProgress(episodeNumber) {
  const entry = getHistory().find(
    x => x.id === animeId && String(x.episode) === String(episodeNumber)
  );

  return entry && entry.time ? entry.time : 0;
}

function normalizeEpisodes(raw) {
  return (raw || []).map((ep, idx) => ({
    id: ep.id,
    number: ep.bolumNumarasi ?? ep.number ?? ep.displayNumber ?? idx + 1,
    title: ep.baslik ?? ep.title ?? "Bölüm",
    isPlayable: ep.oynanabilir ?? ep.isPlayable ?? true
  })).filter(ep => ep.id);
}

function extractEpisodesFromSeason(seasonObj) {
  if (!seasonObj || typeof seasonObj !== "object") return [];

  if (Array.isArray(seasonObj.episodes)) return seasonObj.episodes;
  if (Array.isArray(seasonObj.bolumler)) return seasonObj.bolumler;

  for (const key of Object.keys(seasonObj)) {
    const val = seasonObj[key];
    if (
      Array.isArray(val) &&
      val.length > 0 &&
      val[0] &&
      typeof val[0] === "object" &&
      ("id" in val[0] || "number" in val[0] || "bolumNumarasi" in val[0])
    ) {
      return val;
    }
  }

  return [];
}

async function fetchSeasonData() {
  if (!animeId) throw new Error("Anime ID yok");

  const res = await fetch(
    `/api/anihub?path=/v1/animes/${encodeURIComponent(animeId)}/episodes`
  );

  if (!res.ok) throw new Error(`Bölüm listesi HTTP ${res.status}`);
  const json = await res.json();
  const veri = json?.veri || json?.data || {};

  if (Array.isArray(veri.episodes) && veri.episodes.length > 0) {
    return [
      {
        label: "Bölümler",
        episodes: normalizeEpisodes(veri.episodes)
      }
    ];
  }

  const sezonlar =
    veri.groupSeasonData?.seasons ||
    veri.grupSezonVerileri?.sezonlar;

  if (Array.isArray(sezonlar) && sezonlar.length > 0) {
    return sezonlar.map((s, idx) => ({
      label: s.label || s.etiket || `Sezon ${s.order || s.sezon || idx + 1}`,
      episodes: normalizeEpisodes(extractEpisodesFromSeason(s))
    }));
  }

  const flat = veri.bolumler || veri.episodes || json?.bolumler || [];

  return [
    {
      label: "Bölümler",
      episodes: normalizeEpisodes(flat)
    }
  ];
}

async function fetchPlayback(episodeId) {
  const res = await fetch(
    `/api/anihub?path=/v1/episodes/${encodeURIComponent(episodeId)}/playback`
  );

  if (!res.ok) throw new Error(`Playback HTTP ${res.status}`);

  const json = await res.json();

  return json?.veri || json?.data || json;
}

async function fetchToken(key) {
  const res = await fetch(
    `/api/anihub?action=token&key=${encodeURIComponent(key)}`
  );

  const json = await res.json();
  return json?.veri?.token || json?.data?.token || json?.token || null;
}

function getPlayableEpisodes() {
  const result = [];

  allSeasons.forEach((season, seasonIndex) => {
    season.episodes.forEach(ep => {
      if (ep.isPlayable && ep.id) {
        result.push({ episode: ep, seasonIndex });
      }
    });
  });

  return result;
}

function getCurrentPlayableIndex() {
  if (!currentEpisode) return -1;
  return getPlayableEpisodes().findIndex(
    item => item.episode.id === currentEpisode.id
  );
}

function updateNavigation() {
  const list = getPlayableEpisodes();
  const index = getCurrentPlayableIndex();

  if (dom.prev) dom.prev.disabled = index <= 0;

  if (dom.next) {
    dom.next.disabled = index < 0 || index >= list.length - 1;
  }
}

function goToRelativeEpisode(direction) {
  const list = getPlayableEpisodes();
  const index = getCurrentPlayableIndex();
  const target = list[index + direction];

  if (!target) return;

  showSeason(target.seasonIndex);
  playEpisode(target.episode);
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
    <button type="button" class="season-btn${index === currentSeasonIndex ? " active" : ""}" data-index="${index}">
      ${season.label} <span>${season.episodes.length}</span>
    </button>
  `).join("");
}

function renderEpisodes(episodes) {
  if (!dom.episodeList) return;

  dom.episodeList.innerHTML = "";

  if (!episodes.length) {
    dom.episodeList.innerHTML =
      '<p class="empty">Bu sezon için bölüm bulunamadı.</p>';
    if (dom.episodesStatus) dom.episodesStatus.textContent = "";
    return;
  }

  const frag = document.createDocumentFragment();

  episodes.forEach(ep => {
    const btn = document.createElement("button");

    btn.type = "button";
    btn.className = "episode-button";
    btn.disabled = !ep.isPlayable;

    if (currentEpisode && currentEpisode.id === ep.id) {
      btn.classList.add("active");
    }

    const saved = getSavedProgress(ep.number);
    const progress = saved
      ? `<span class="ep-progress">İzleme: ${Math.floor(saved / 60)}:${String(Math.floor(saved % 60)).padStart(2, "0")}</span>`
      : "";

    btn.innerHTML =
      `<span class="ep-num">${ep.number}.</span><span class="ep-title">${ep.title}</span>${progress}`;

    btn.addEventListener("click", () => playEpisode(ep));

    frag.appendChild(btn);
  });

  dom.episodeList.appendChild(frag);
  if (dom.episodesStatus) {
    dom.episodesStatus.textContent = `${episodes.length} bölüm`;
  }

  if (dom.episodeCount) {
    dom.episodeCount.textContent = `${episodes.length} bölüm`;
  }
}

function refreshEpisodeSelection() {
  document.querySelectorAll(".episode-button").forEach(
    btn => btn.classList.remove("active")
  );

  if (!currentEpisode) return;

  const episodes = allSeasons[currentSeasonIndex]?.episodes || [];
  const index = episodes.findIndex(
    ep => ep.id === currentEpisode.id
  );

  if (index >= 0) {
    const buttons = dom.episodeList.querySelectorAll(".episode-button");
    buttons[index]?.classList.add("active");
  }
}

function showSeason(index) {
  if (!allSeasons[index]) return;

  currentSeasonIndex = index;

  renderSeasonBar();
  renderEpisodes(allSeasons[index].episodes);
  updateNavigation();
}

function selectJapaneseAudio(hls) {
  const tracks = hls.audioTracks || [];
  const ja = tracks.find(track => {
    const lang = (track.lang || "").toLowerCase();
    const name = (track.name || "").toLowerCase();

    return (
      lang === "ja" ||
      lang.startsWith("ja-") ||
      lang === "jp" ||
      name.includes("japanese") ||
      name.includes("japon") ||
      name === "audio_1"
    );
  });

  if (ja && hls.audioTrack !== ja.id) {
    hls.audioTrack = ja.id;
  }
}

function applyPlayerSize(size) {
  currentSize = size;
  if (dom.player) dom.player.dataset.size = size;

  if (dom.sizeBar) {
    dom.sizeBar.querySelectorAll("button").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.size === size);
    });
  }
}

function applyPlayerRatio(ratio) {
  currentRatio = ratio;

  if (dom.player) {
    dom.player.dataset.ratio = ratio;

    if (ratio === "original") {
      const video = dom.player.querySelector("video");
      if (video) {
        video.style.aspectRatio = "auto";
        video.style.objectFit = "contain";
      }
    }
  }

  if (dom.ratioBar) {
    dom.ratioBar.querySelectorAll("button").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.ratio === ratio);
    });
  }
}

function attachVideo(streamUrl, subtitles, startAt = 0) {
  destroyPlayer();

  const video = document.createElement("video");
  video.controls = true;
  video.autoplay = true;
  video.playsInline = true;
  video.crossOrigin = "anonymous";
  video.preload = "auto";

  dom.player.appendChild(video);

  applyPlayerSize(currentSize);
  applyPlayerRatio(currentRatio);

  if (Array.isArray(subtitles) && subtitles.length) {
    const trSub =
      subtitles.find(s => (s.language || "").toLowerCase() === "tr") ||
      subtitles[0];

    const subUrl = trSub?.url || trSub?.src;
    if (subUrl) {
      const track = document.createElement("track");

      track.kind = "subtitles";
      track.label = trSub.label || "Türkçe";
      track.srclang = (trSub.language || "tr").toLowerCase();
      track.src =
        `/api/anihub?action=stream&url=${encodeURIComponent(subUrl)}`;

      track.default = true;

      video.appendChild(track);
      video.addEventListener("loadeddata", () => {
        if (video.textTracks?.length) {
          video.textTracks[0].mode = "showing";
        }
      }, { once: true });

      if (dom.subtitleBox) dom.subtitleBox.hidden = false;

      if (dom.subtitleInfo) {
        dom.subtitleInfo.textContent =
          `${trSub.label || "Türkçe"} altyazı etkin`;
      }
    }
  }

  const proxyUrl =
    `/api/anihub?action=stream&url=${encodeURIComponent(streamUrl)}`;

  if (streamUrl.includes(".m3u8") && window.Hls && window.Hls.isSupported()) {
    hlsInstance = new Hls({ maxBufferLength: 30 });

    hlsInstance.loadSource(proxyUrl);
    hlsInstance.attachMedia(video);

    hlsInstance.on(Hls.Events.MANIFEST_PARSED, () => {
      selectJapaneseAudio(hlsInstance);

      if (startAt > 0) {
        try {
          video.currentTime = startAt;
        } catch {}
      }

      video.play().catch(() => {});
    });

    hlsInstance.on(
      Hls.Events.AUDIO_TRACKS_UPDATED,
      () => selectJapaneseAudio(hlsInstance)
    );

    hlsInstance.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_, data) => {
      const track = (hlsInstance.audioTracks || []).find(
        item => item.id === data.id
      );

      if ((track?.lang || "").toLowerCase().startsWith("en")) {
        setTimeout(() => {
          if (hlsInstance) selectJapaneseAudio(hlsInstance);
        }, 100);
      }
    });

    hlsInstance.on(Hls.Events.ERROR, (_, data) => {
      if (data.fatal) setStatus(`HLS hatası: ${data.type}`);
    });

  } else {
    video.src = proxyUrl;

    if (startAt > 0) {
      video.addEventListener("loadedmetadata", () => {
        try {
          video.currentTime = startAt;
        } catch {}
      }, { once: true });
    }

    video.play().catch(() => {});
  }

  video.addEventListener("timeupdate", () => {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;

      if (currentEpisode) {
        upsertHistory(currentEpisode.number, video.currentTime);
      }
    }, 3000);
  });

  video.addEventListener("ended", () => {
    if (dom.autoNext?.checked) {
      goToRelativeEpisode(1);
    } else {
      setStatus("Bölüm tamamlandı.");
    }
  });

  video.addEventListener("loadedmetadata", () => {
    if (currentRatio === "original") {
      video.style.aspectRatio = "auto";
    }
  });

  video.addEventListener("error", () => {
    setStatus("Video yüklenirken bir hata oluştu.");
  });
}

async function playEpisode(ep, startAt = 0) {
  if (!dom.player || !ep?.id || isChangingEpisode) return;

  isChangingEpisode = true;
  currentEpisode = ep;

  refreshEpisodeSelection();
  updateNavigation();

  setStatus(`${ep.number}. bölüm hazırlanıyor...`);

  destroyPlayer();
  dom.player.innerHTML = `
    <div class="player-placeholder">
      <span class="loading-spinner"></span>
      <p>Bölüm yükleniyor...</p>
    </div>
  `;

  try {
    const pb = await fetchPlayback(ep.id);

    let streamUrl =
      pb.masterPlaylistUrl || pb.streamUrl || pb.playlistUrl || "";

    const key = pb.masterPlaylistKey || pb.playlistKey || "";

    if (!streamUrl && key) {
      streamUrl = `https://media.anihub.com.tr/${key.replace(/^\//, "")}`;
    }

    if (!streamUrl) {
      const srcList = pb.sources || pb.streams || [];
      const first = srcList.find(source => source.url || source.src);

      if (first) streamUrl = first.url || first.src;
    }

    if (!streamUrl) throw new Error("Akış URL'si bulunamadı");

    if (key) {
      try {
        const token = await fetchToken(key);
        if (token) {
          streamUrl +=
            (streamUrl.includes("?") ? "&" : "?") +
            "token=" + encodeURIComponent(token);
        }
      } catch {}
    }

    const subtitles = pb.altyazilar || pb.subtitles || pb.tracks || [];

    const saved = startAt > 0
      ? startAt
      : getSavedProgress(ep.number);

    attachVideo(streamUrl, subtitles, saved);
    upsertHistory(ep.number, saved);

    const seasonLabel = allSeasons[currentSeasonIndex]?.label || "";
    setStatus(
      `${animeTitle} — ${seasonLabel} — ${ep.number}. bölüm oynatılıyor`
    );

    refreshEpisodeSelection();
    updateNavigation();

  } catch (err) {
    dom.player.innerHTML = `
      <div class="player-placeholder error-placeholder">
        <span>!</span>
        <p>Video açılamadı: ${err.message}</p>
      </div>
    `;

    setStatus(`Hata: ${err.message}`);

  } finally {
    isChangingEpisode = false;
  }
}

function toggleFullscreen() {
  if (!dom.player) return;
  if (!document.fullscreenElement) {
    dom.player.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.();
  }
}

function updateCommentsCount(count) {
  if (dom.commentsCount) {
    dom.commentsCount.textContent = String(count);
  }

  if (dom.commentsModalCount) {
    dom.commentsModalCount.textContent = `${count} yorum`;
  }
}

// HTML içine güvenli metin yerleştirme
function escapeHTML(value) {
  return String(value || "").replace(/[<>&"']/g, ch => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    '"': "&quot;",
    "'": "&#39;"
  }[ch]));
}

// Yorumdaki profil fotoğrafı
function renderCommentItem(c) {
  const initial = (c.name || "?").charAt(0).toUpperCase();
  const userId = String(c.userId || "");
  const avatarUrl = String(c.avatar || "");

  const avatarContent = avatarUrl
    ? `<img class="avatar sm" src="${escapeHTML(avatarUrl)}" alt="">`
    : `<span class="avatar sm">${escapeHTML(initial)}</span>`;

  const avatar = userId
    ? `<button type="button" class="lv-comment-avatar" data-profile-user-id="${escapeHTML(userId)}" aria-label="Profili görüntüle">${avatarContent}</button>`
    : avatarContent;

  const date = new Date(c.createdAt || Date.now());

  const timeStr = date.toLocaleString("tr-TR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });

  return `
    <div class="comment-item">
      ${avatar}
      <div class="comment-body">
        <div class="comment-head">
          <span class="comment-name">${escapeHTML(c.name || "Misafir")}</span>
          <span class="comment-time">${timeStr}</span>
        </div>
        <div class="comment-text">${escapeHTML(c.text || "")}</div>
      </div>
    </div>
  `;
}

// Yorum sahiplerinin güncel profil bilgilerini al
async function addCommentProfiles(comments) {
  const userIds = [
    ...new Set(
      comments
        .map(comment => String(comment.userId || ""))
        .filter(Boolean)
    )
  ];

  const profiles = new Map();

  await Promise.all(userIds.map(async userId => {
    try {
      const response = await fetch(
        `/api/profiles?userId=${encodeURIComponent(userId)}`
      );

      if (!response.ok) return;

      const result = await response.json();
      if (result.profile) {
        profiles.set(userId, result.profile);
      }
    } catch (error) {
      // Profil alınamazsa yorum yine gösterilir.
    }
  }));

  return comments.map(comment => {
    const profile = profiles.get(String(comment.userId || ""));

    if (!profile) return comment;

    return {
      ...comment,
      name: profile.userName || comment.name,
      avatar: profile.avatar || comment.avatar || ""
    };
  });
}async function loadComments() {
  if (!dom.commentList) return;

  const target = `${animeId}:${animeSlug}`;

  try {
    const res = await fetch(
      `/api/comments?target=${encodeURIComponent(target)}`
    );

    const json = await res.json();

    if (json.disabled) {
      dom.commentList.innerHTML =
        '<p class="empty">Yorumlar şu an kullanılamıyor.</p>';

      updateCommentsCount(0);
      return;
    }

    let list = json.comments || [];

    // Kullanıcı profillerini yorumlara ekle
    list = await addCommentProfiles(list);

    updateCommentsCount(list.length);

    dom.commentList.innerHTML = list.length
      ? list.map(renderCommentItem).join("")
      : '<p class="empty">Henüz yorum yok. İlk yorumu sen yaz!</p>';

    commentsLoaded = true;

  } catch (err) {
    dom.commentList.innerHTML =
      `<p class="empty">Yorumlar yüklenemedi: ${escapeHTML(err.message)}</p>`;
  }
}

function openComments() {
  if (!dom.commentsModal) return;

  dom.commentsModal.classList.add("open");
  dom.commentsModal.setAttribute("aria-hidden", "false");
  document.body.classList.add("modal-open");

  if (!commentsLoaded) loadComments();
}

function closeComments() {
  if (!dom.commentsModal) return;

  dom.commentsModal.classList.remove("open");
  dom.commentsModal.setAttribute("aria-hidden", "true");

  document.body.classList.remove("modal-open");
}

function bindComments() {
  dom.commentsFab?.addEventListener("click", openComments);
  dom.commentsClose?.addEventListener("click", closeComments);
  dom.commentsBackdrop?.addEventListener("click", closeComments);

  // Yalnızca profil fotoğrafına basılınca profil sayfasını aç
  dom.commentList?.addEventListener("click", event => {
    const avatarButton = event.target.closest(
      ".lv-comment-avatar[data-profile-user-id]"
    );

    if (!avatarButton) return;

    const userId = avatarButton.dataset.profileUserId;
    if (!userId) return;

    window.location.href =
      `profile.html?userId=${encodeURIComponent(userId)}`;
  });

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") closeComments();
  });

  dom.commentForm?.addEventListener("submit", async e => {
    e.preventDefault();

    let user = null;
    try {
      user = JSON.parse(localStorage.getItem("lv:user") || "null");
    } catch {
      user = null;
    }

    if (!user?.userId) {
      alert("Yorum yapmak için kayıt ol veya giriş yap!");
      window.location.href = "account.html";
      return;
    }

    const text = (dom.commentInput?.value || "").trim();

    if (!text) return;

    const comment = {
      id: String(Date.now()),
      userId: user.userId,
      name: user.name || "Kullanıcı",
      email: user.email || "",
      avatar: user.picture || "",
      text,
      episode: currentEpisode ? currentEpisode.number : null,
      createdAt: Date.now()
    };

    const target = `${animeId}:${animeSlug}`;

    try {
      const res = await fetch(
        `/api/comments?target=${encodeURIComponent(target)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ comment })
        }
      );

      const json = await res.json();

      if (!res.ok || json.error) {
        throw new Error(json.error || "Yorum gönderilemedi.");
      }

      dom.commentInput.value = "";
      await loadComments();

    } catch (err) {
      alert("Yorum gönderilemedi: " + err.message);
    }
  });
}

function bindControls() {
  dom.prev?.addEventListener("click", () => goToRelativeEpisode(-1));
  dom.next?.addEventListener("click", () => goToRelativeEpisode(1));
  dom.fullscreen?.addEventListener("click", toggleFullscreen);

  dom.sizeBar?.addEventListener("click", event => {
    const btn = event.target.closest("[data-size]");
    if (!btn) return;
    applyPlayerSize(btn.dataset.size);
  });

  dom.ratioBar?.addEventListener("click", event => {
    const btn = event.target.closest("[data-ratio]");
    if (!btn) return;
    applyPlayerRatio(btn.dataset.ratio);
  });

  dom.seasonBar?.addEventListener("click", event => {
    const btn = event.target.closest(".season-btn");
    if (!btn) return;
    showSeason(Number(btn.dataset.index));
  });

  document.addEventListener("fullscreenchange", () => {
    if (dom.fullscreen) {
      dom.fullscreen.textContent = document.fullscreenElement
        ? "⛶ Tam ekrandan çık"
        : "⛶ Tam ekran";
    }
  });

  document.addEventListener("keydown", event => {
    if (
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement
    ) return;

    if (event.key === "ArrowRight" && event.altKey) {
      goToRelativeEpisode(1);
    }

    if (event.key === "ArrowLeft" && event.altKey) {
      goToRelativeEpisode(-1);
    }
  });
}

async function init() {
  if (dom.title) dom.title.textContent = animeTitle;

  if (dom.poster) {
    dom.poster.src = posterUrl(posterKey) ||
      "https://via.placeholder.com/300x450/12121a/8a8a9e?text=No+Image";

    dom.poster.onerror = function() {
      this.onerror = null;
      this.src = "https://via.placeholder.com/300x450/12121a/8a8a9e?text=No+Image";
    };
  }

  document.title = `${animeTitle} — LordVerse`;

  bindControls();
  bindComments();

  try {
    allSeasons = await fetchSeasonData();

    if (!allSeasons.length) {
      throw new Error("Bu anime için bölüm bulunamadı.");
    }

    showSeason(0);

    if (startEpisodeParam) {
      const episodeNumber = Number(startEpisodeParam);
      let found = false;

      for (let i = 0; i < allSeasons.length; i++) {
        const episode = allSeasons[i].episodes.find(
          item => Number(item.number) === episodeNumber
        );

        if (episode) {
          showSeason(i);
          await playEpisode(episode, startTimeParam || 0);
          found = true;
          break;
        }
      }

      if (!found) {
        setStatus("Kayıtlı bölüm bulunamadı. Bir bölüm seçebilirsin.");
      }
    }

    updateNavigation();

  } catch (err) {
    if (dom.episodeList) {
      dom.episodeList.innerHTML =
        `<p class="empty">Bölümler yüklenemedi: ${escapeHTML(err.message)}</p>`;
    }

    if (dom.episodeCount) {
      dom.episodeCount.textContent = "Bölümler yüklenemedi";
    }
  }

  loadComments();
}

init();
