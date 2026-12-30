(() => {
  "use strict";

  const ENDPOINT = "https://fra.cloud.appwrite.io/v1";
  const PROJECT = "6b341a5900379a8cf438";
  const SDK_URL = "https://cdn.jsdelivr.net/npm/appwrite@17.0.0";

  const WATCHED_KEY = "lvWatched";
  const FAVORITES_KEY = "lvFavorites";
  const PAGE_SIZE = 6;

  let client;
  let account;
  let prefs = {};
  let watched = [];
  let favorites = [];
  let currentUser = null;
  let accountBuilt = false;

  function loadSDK() {
    return new Promise((resolve, reject) => {
      if (window.Appwrite) {
        resolve();
        return;
      }

      const script = document.createElement("script");
      script.src = SDK_URL;
      script.onload = resolve;
      script.onerror = () => reject(new Error("Appwrite yüklenemedi."));
      document.head.appendChild(script);
    });
  }

  async function connect() {
    await loadSDK();

    if (!account) {
      client = new Appwrite.Client()
        .setEndpoint(ENDPOINT)
        .setProject(PROJECT);

      account = new Appwrite.Account(client);
    }

    currentUser = await account.get();
    prefs = await account.getPrefs();

    watched = Array.isArray(prefs[WATCHED_KEY])
      ? prefs[WATCHED_KEY]
      : [];

    favorites = Array.isArray(prefs[FAVORITES_KEY])
      ? prefs[FAVORITES_KEY]
      : [];

    return currentUser;
  }

  async function saveLists() {
    const latest = await account.getPrefs();

    prefs = {
      ...latest,
      [WATCHED_KEY]: watched.slice(0, 100),
      [FAVORITES_KEY]: favorites.slice(0, 100)
    };

    await account.updatePrefs(prefs);
  }

  function animeKey(item) {
    return String(item.id || item.slug || item.title || "");
  }

  function escapeHTML(value) {
    return String(value || "").replace(/[&<>"']/g, char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[char]);
  }

  function posterURL(key) {
    if (!key) return "";
    if (/^https?:\/\//i.test(key)) return key;

    return `https://cdn.anihub.com.tr/${String(key).replace(/^\//, "")}`;
  }

  function animeURL(item) {
    const params = new URLSearchParams();

    if (item.id) params.set("id", item.id);
    if (item.slug) params.set("slug", item.slug);
    if (item.title) params.set("title", item.title);
    if (item.posterKey) params.set("poster", item.posterKey);

    return `anime.html?${params.toString()}`;
  }

  function makeCurrentAnime() {
    const params = new URLSearchParams(location.search);

    return {
      id: params.get("id") || "",
      slug: params.get("slug") || "",
      title: params.get("title") || "Anime",
      posterKey: params.get("poster") || "",
      updatedAt: Date.now()
    };
  }

  function showLoginMessage() {
    alert("Bu özelliği kullanmak için giriş yapmalısın.");
    location.href = "account.html";
  }

  async function toggleItem(type, item) {
    if (!currentUser) {
      showLoginMessage();
      return;
    }

    const list = type === "watched" ? watched : favorites;
    const key = animeKey(item);
    const exists = list.some(x => animeKey(x) === key);

    if (exists) {
      if (type === "watched") {
        watched = watched.filter(x => animeKey(x) !== key);
      } else {
        favorites = favorites.filter(x => animeKey(x) !== key);
      }
    } else {
      const updated = {
        ...item,
        updatedAt: Date.now()
      };

      if (type === "watched") {
        watched = [updated, ...watched.filter(x => animeKey(x) !== key)];
      } else {
        favorites = [updated, ...favorites.filter(x => animeKey(x) !== key)];
      }
    }

    await saveLists();

    if (type === "watched") {
      updateAnimeButtons();
    } else {
      updateAnimeButtons();
    }

    renderAccountLists();
  }

  function updateAnimeButtons() {
    const item = makeCurrentAnime();
    const key = animeKey(item);

    const watchedButton = document.getElementById("lv-watched-button");
    const favoriteButton = document.getElementById("lv-favorite-button");

    if (watchedButton) {
      const active = watched.some(x => animeKey(x) === key);
      watchedButton.textContent = active ? "✓ İzledim" : "✓ İzledim";
      watchedButton.classList.toggle("active", active);
    }

    if (favoriteButton) {
      const active = favorites.some(x => animeKey(x) === key);
      favoriteButton.textContent = active
        ? "♥ Favorilerde"
        : "♡ Favorilere Ekle";

      favoriteButton.classList.toggle("active", active);
    }
  }

  async function setupAnimePage() {
    const title = document.getElementById("anime-title");
    const detail = document.querySelector(".detail-head");

    if (!title || !detail) return;

    const actions = document.createElement("section");
    actions.className = "lv-anime-actions";
    actions.innerHTML = `
      <button type="button" id="lv-watched-button">
        ✓ İzledim
      </button>
      <button type="button" id="lv-favorite-button">
        ♡ Favorilere Ekle
      </button>
      <p id="lv-action-message"></p>
    `;

    detail.insertAdjacentElement("afterend", actions);

    document.getElementById("lv-watched-button")
      .addEventListener("click", async () => {
        try {
          await toggleItem("watched", makeCurrentAnime());
          showActionMessage("İzlenen animeler listen güncellendi.");
        } catch (error) {
          showActionMessage(error.message || "Kaydedilemedi.");
        }
      });

    document.getElementById("lv-favorite-button")
      .addEventListener("click", async () => {
        try {
          await toggleItem("favorites", makeCurrentAnime());
          showActionMessage("Favori listen güncellendi.");
        } catch (error) {
          showActionMessage(error.message || "Kaydedilemedi.");
        }
      });

    try {
      await connect();
      updateAnimeButtons();
    } catch {
      currentUser = null;
    }
  }

  function showActionMessage(message) {
    const element = document.getElementById("lv-action-message");
    if (element) element.textContent = message;
  }

  function addDashboardStyles() {
    if (document.getElementById("lv-library-styles")) return;

    const style = document.createElement("style");
    style.id = "lv-library-styles";

    style.textContent = `
      .lv-anime-actions {
        display:flex;
        flex-wrap:wrap;
        gap:12px;
        margin:20px 0 28px;
      }

      .lv-anime-actions button {
        flex:1;
        min-width:145px;
        padding:14px 16px;
        border-radius:12px;
        border:1px solid #7042b8;
        background:#171124;
        color:#e8d9ff;
        font-weight:800;
        font-size:14px;
        cursor:pointer;
      }

      .lv-anime-actions button.active {
        background:linear-gradient(110deg,#914cff,#6332c4);
        color:white;
      }

      #lv-action-message {
        width:100%;
        color:#bda2e8;
        font-size:12px;
      }

      #profile-area.lv-account-ready {
        text-align:left;
      }

      .lv-hero {
        position:relative;
        display:flex;
        align-items:flex-end;
        gap:22px;
        min-height:260px;
        padding:28px;
        margin:25px 0;
        overflow:hidden;
        border-radius:24px;
        border:1px solid rgba(255,255,255,.1);
        background:
          radial-gradient(ellipse at 90% 10%,#54247c 0%,transparent 55%),
          linear-gradient(135deg,#090811,#171025 70%,#090811);
      }

      .lv-hero .avatar {
        flex:none;
        width:125px;
        height:125px;
        margin:0;
        border:3px solid #a66aff;
        box-shadow:0 0 25px #914cff55;
        font-size:38px;
      }

      .lv-hero-info {
        min-width:0;
      }

      .lv-hero-info h2 {
        font-size:25px;
        overflow-wrap:anywhere;
      }

      .lv-hero-info p {
        color:#aaa4bb;
        margin-top:8px;
        overflow-wrap:anywhere;
      }

      .lv-member {
        display:inline-block;
        margin-top:15px;
        padding:9px 14px;
        border:1px solid #7042b8;
        border-radius:30px;
        background:#2a1742;
        color:#d9baff;
        font-size:12px;
        font-weight:800;
      }

      .lv-stats {
        display:grid;
        grid-template-columns:1fr 1fr;
        gap:14px;
        margin:22px 0;
      }

      .lv-stat {
        padding:20px 12px;
        text-align:center;
        border:1px solid rgba(255,255,255,.1);
        border-radius:18px;
        background:#11101d;
      }

      .lv-stat strong {
        display:block;
        color:#c18cff;
        font-size:27px;
        margin-bottom:8px;
      }

      .lv-stat span {
        color:#aaa4bb;
        font-size:13px;
      }

      .lv-panel {
        padding:24px;
        margin:22px 0;
        border:1px solid rgba(255,255,255,.1);
        border-radius:20px;
        background:#11101d;
      }

      .lv-panel h2 {
        font-size:21px;
        margin-bottom:18px;
      }

      .lv-bio {
        color:#bcb6ca;
        line-height:1.7;
        white-space:pre-wrap;
      }

      .lv-library-grid {
        display:grid;
        grid-template-columns:repeat(3,minmax(0,1fr));
        gap:14px;
      }

      .lv-library-card {
        min-width:0;
        overflow:hidden;
        border:1px solid rgba(255,255,255,.09);
        border-radius:14px;
        background:#0b0a13;
        color:white;
        text-decoration:none;
      }

      .lv-library-card img {
        display:block;
        width:100%;
        aspect-ratio:2/3;
        object-fit:cover;
        background:#20172e;
      }

      .lv-library-card strong {
        display:block;
        padding:10px;
        font-size:13px;
        line-height:1.4;
        overflow-wrap:anywhere;
      }

      .lv-empty {
        padding:22px 10px;
        color:#9993aa;
        text-align:center;
        border:1px dashed #383044;
        border-radius:14px;
        grid-column:1/-1;
      }

      .lv-pagination {
        display:flex;
        justify-content:center;
        align-items:center;
        gap:12px;
        margin-top:20px;
      }

      .lv-pagination button {
        border:1px solid #68409c;
        border-radius:9px;
        background:#211632;
        color:white;
        padding:9px 15px;
        cursor:pointer;
      }

      .lv-pagination button:disabled {
        opacity:.35;
        cursor:not-allowed;
      }

      .lv-pagination span {
        color:#c8b4e4;
        font-size:13px;
      }

      .lv-editor-details {
        margin-top:25px;
        padding:18px;
        border:1px solid rgba(255,255,255,.1);
        border-radius:15px;
        background:#0e0d18;
      }

      .lv-editor-details summary {
        color:#d7baff;
        font-weight:800;
        cursor:pointer;
      }

      .lv-editor-details .profile-editor {
        margin-top:15px;
      }

      #profile-area .logout {
        margin-top:22px;
      }

      @media(max-width:560px) {
        .lv-hero {
          min-height:230px;
          padding:20px;
          gap:16px;
        }

        .lv-hero .avatar {
          width:100px;
          height:100px;
        }

        .lv-hero-info h2 {
          font-size:20px;
        }

        .lv-library-grid {
          grid-template-columns:repeat(2,minmax(0,1fr));
        }

        .lv-panel {
          padding:18px;
        }
      }
    `;

    document.head.appendChild(style);
  }

  const pages = {
    watched: 1,
    favorites: 1
  };

  function renderList(type, list) {
    const grid = document.getElementById(`lv-${type}-grid`);
    const pagination = document.getElementById(`lv-${type}-pagination`);

    if (!grid || !pagination) return;

    const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));

    pages[type] = Math.min(pages[type], totalPages);

    const start = (pages[type] - 1) * PAGE_SIZE;
    const visible = list.slice(start, start + PAGE_SIZE);

    if (!visible.length) {
      grid.innerHTML = `
        <div class="lv-empty">
          Henüz burada gösterilecek anime yok.
        </div>
      `;
    } else {
      grid.innerHTML = visible.map(item => {
        const image = posterURL(item.posterKey);
        const url = animeURL(item);

        return `
          <a class="lv-library-card" href="${escapeHTML(url)}">
            <img
              src="${escapeHTML(image)}"
              alt="${escapeHTML(item.title)}"
              loading="lazy"
              onerror="this.style.opacity='.2'"
            >
            <strong>${escapeHTML(item.title)}</strong>
          </a>
        `;
      }).join("");
    }

    pagination.innerHTML = `
      <button type="button" data-page="prev" ${pages[type] <= 1 ? "disabled" : ""}>
        ‹
      </button>
      <span>${pages[type]} / ${totalPages}</span>
      <button type="button" data-page="next" ${pages[type] >= totalPages ? "disabled" : ""}>
        ›
      </button>
    `;

    pagination.querySelector('[data-page="prev"]')
      .addEventListener("click", () => {
        if (pages[type] > 1) pages[type]--;
        renderList(type, list);
      });

    pagination.querySelector('[data-page="next"]')
      .addEventListener("click", () => {
        if (pages[type] < totalPages) pages[type]++;
        renderList(type, list);
      });
  }

  function renderAccountLists() {
    const watchedCount = document.getElementById("lv-watched-count");
    const favoriteCount = document.getElementById("lv-favorite-count");

    if (watchedCount) watchedCount.textContent = watched.length;
    if (favoriteCount) favoriteCount.textContent = favorites.length;

    renderList("watched", watched);
    renderList("favorites", favorites);
  }

  function buildAccountDashboard() {
    if (accountBuilt) return;

    const area = document.getElementById("profile-area");
    if (!area) return;

    const avatar = document.getElementById("avatar");
    const name = document.getElementById("profile-name");
    const email = document.getElementById("profile-email");
    const editor = area.querySelector(".profile-editor");
    const logout = document.getElementById("logout-button");

    if (!avatar || !name || !email || !editor || !logout) return;

    accountBuilt = true;
    addDashboardStyles();

    const dashboard = document.createElement("div");
    dashboard.className = "lv-dashboard";

    const hero = document.createElement("div");
    hero.className = "lv-hero";

    const info = document.createElement("div");
    info.className = "lv-hero-info";

    info.appendChild(name);
    info.appendChild(email);

    const member = document.createElement("span");
    member.className = "lv-member";
    member.textContent = "✦ LORDVERSE ÜYESİ";
    info.appendChild(member);

    hero.appendChild(avatar);
    hero.appendChild(info);

    const stats = document.createElement("div");
    stats.className = "lv-stats";
    stats.innerHTML = `
      <div class="lv-stat">
        <strong id="lv-watched-count">0</strong>
        <span>İzlenen Animeler</span>
      </div>
      <div class="lv-stat">
        <strong id="lv-favorite-count">0</strong>
        <span>Favoriler</span>
      </div>
    `;

    const bioPanel = document.createElement("section");
    bioPanel.className = "lv-panel";
    bioPanel.innerHTML = `
      <h2>Hakkımda</h2>
      <p class="lv-bio" id="lv-bio-text">Henüz bir biyografi eklenmemiş.</p>
    `;

    const watchedPanel = document.createElement("section");
    watchedPanel.className = "lv-panel";
    watchedPanel.innerHTML = `
      <h2>İzlenen Animeler</h2>
      <div class="lv-library-grid" id="lv-watched-grid"></div>
      <div class="lv-pagination" id="lv-watched-pagination"></div>
    `;

    const favoritePanel = document.createElement("section");
    favoritePanel.className = "lv-panel";
    favoritePanel.innerHTML = `
      <h2>Favoriler</h2>
      <div class="lv-library-grid" id="lv-favorites-grid"></div>
      <div class="lv-pagination" id="lv-favorites-pagination"></div>
    `;

    const editorDetails = document.createElement("details");
    editorDetails.className = "lv-editor-details";

    const summary = document.createElement("summary");
    summary.textContent = "Profili Düzenle";
    editorDetails.appendChild(summary);
    editorDetails.appendChild(editor);

    dashboard.append(
      hero,
      stats,
      bioPanel,
      watchedPanel,
      favoritePanel,
      editorDetails,
      logout
    );

    area.classList.add("lv-account-ready");
    area.innerHTML = "";
    area.appendChild(dashboard);

    const bioInput = document.getElementById("edit-bio");

    if (bioInput) {
      const updateBio = () => {
        const text = bioInput.value.trim();
        document.getElementById("lv-bio-text").textContent =
          text || "Henüz bir biyografi eklenmemiş.";
      };

      bioInput.addEventListener("input", updateBio);
      updateBio();
    }

    const saveButton = document.getElementById("save-profile");

    saveButton?.addEventListener("click", () => {
      setTimeout(() => {
        const bio = document.getElementById("edit-bio")?.value || "";
        const bioText = document.getElementById("lv-bio-text");

        if (bioText) {
          bioText.textContent = bio.trim() || "Henüz bir biyografi eklenmemiş.";
        }
      }, 500);
    });

    renderAccountLists();
  }

  async function setupAccountPage() {
    const area = document.getElementById("profile-area");
    if (!area) return;

    const observer = new MutationObserver(async () => {
      if (area.classList.contains("hidden")) return;

      observer.disconnect();

      try {
        await connect();
        buildAccountDashboard();
        renderAccountLists();
      } catch (error) {
        console.error("LordVerse listeleri yüklenemedi:", error);
      }
    });

    observer.observe(area, {
      attributes: true,
      attributeFilter: ["class"]
    });

    if (!area.classList.contains("hidden")) {
      try {
        await connect();
        buildAccountDashboard();
        renderAccountLists();
      } catch (error) {
        console.error("LordVerse listeleri yüklenemedi:", error);
      }
    }
  }

  async function start() {
    addDashboardStyles();

    if (document.getElementById("anime-title")) {
      await setupAnimePage();
    }

    if (document.getElementById("profile-area")) {
      await setupAccountPage();
    }
  }

  document.addEventListener("DOMContentLoaded", start);
})();
