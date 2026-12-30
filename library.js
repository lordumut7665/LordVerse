
(() => {
  "use strict";

  const ENDPOINT = "https://fra.cloud.appwrite.io/v1";
  const PROJECT = "6b341a5900379a8cf438";
  const PREF_KEY = "lordverseLibrary";

  const { Client, Account } = Appwrite;
  const client = new Client().setEndpoint(ENDPOINT).setProject(PROJECT);
  const account = new Account(client);

  let currentLibrary = { watched: [], favorites: [] };
  let currentUser = null;
  let activeTab = "watched";
  let currentPage = 1;
  const PAGE_SIZE = 6;

  const params = new URLSearchParams(location.search);
  const isAnimePage = !!document.getElementById("anime-title");
  const isAccountPage = !!document.getElementById("profile-area");

  function escapeHTML(value) {
    return String(value || "").replace(/[&<>"']/g, char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[char]);
  }

  function getAnimeData() {
    const title = document.getElementById("anime-title")?.textContent?.trim()
      || params.get("title")
      || "Anime";

    const id = params.get("id") || params.get("slug") || title;
    const poster = document.getElementById("anime-poster")?.src || "";

    return {
      id: String(id),
      title: title,
      poster: poster,
      slug: params.get("slug") || "",
      addedAt: Date.now()
    };
  }

  function normalizeLibrary(value) {
    return {
      watched: Array.isArray(value?.watched) ? value.watched : [],
      favorites: Array.isArray(value?.favorites) ? value.favorites : []
    };
  }

  async function loadLibrary() {
    currentUser = await account.get();
    const prefs = await account.getPrefs();
    currentLibrary = normalizeLibrary(prefs[PREF_KEY]);
    return currentLibrary;
  }

  async function saveLibrary() {
    const prefs = await account.getPrefs();

    await account.updatePrefs({
      ...prefs,
      [PREF_KEY]: currentLibrary
    });
  }

  function addStyles() {
    if (document.getElementById("lv-library-style")) return;

    const style = document.createElement("style");
    style.id = "lv-library-style";
    style.textContent = `
      .lv-actions{
        display:flex;gap:12px;flex-wrap:wrap;margin:22px 0 28px;
      }
      .lv-action{
        min-height:46px;padding:0 20px;border-radius:13px;
        border:1px solid #49306d;background:#171225;color:#e8dcff;
        font-weight:800;font-size:14px;cursor:pointer;
        transition:.2s;display:flex;align-items:center;gap:9px;
      }
      .lv-action:hover{transform:translateY(-2px);border-color:#a56aff}
      .lv-action.active{
        color:white;background:linear-gradient(110deg,#8d45f5,#6330bd);
        border-color:#a56aff;box-shadow:0 8px 25px #8d45f533;
      }
      .lv-action:disabled{opacity:.6;cursor:wait}
      .lv-library-message{
        width:100%;font-size:12px;color:#c8b3ed;margin-top:2px;
      }
      .lv-profile-hero{
        position:relative;overflow:hidden;border-radius:20px;
        padding:30px;background:
        radial-gradient(ellipse at 80% 0%,#7542ad77,transparent 55%),
        linear-gradient(120deg,#211331,#100e1c 70%);
        border:1px solid #ffffff12;margin-bottom:22px;
      }
      .lv-profile-hero:after{
        content:"";position:absolute;width:220px;height:220px;
        border:1px solid #ffffff12;border-radius:50%;
        right:-70px;top:-110px;pointer-events:none;
      }
      .lv-profile-identity{
        display:flex;align-items:center;gap:20px;position:relative;z-index:1;
      }
      .lv-profile-identity .avatar{
        width:94px;height:94px;flex:0 0 94px;margin:0;
      }
      .lv-profile-identity h2{font-size:25px;margin:0 0 7px}
      .lv-profile-identity p{margin:0;color:#b9accd;font-size:13px}
      .lv-member-tag{
        display:inline-flex;margin-top:10px;padding:6px 11px;
        border-radius:30px;background:#8e4bea2b;color:#d8baff;
        font-size:10px;font-weight:900;letter-spacing:1px;
      }
      .lv-stats{
        display:grid;grid-template-columns:repeat(2,minmax(0,1fr));
        gap:14px;margin:20px 0 28px;
      }
      .lv-stat{
        padding:20px;border-radius:16px;background:#151222;
        border:1px solid #ffffff10;
      }
      .lv-stat span{display:block;color:#aaa0bb;font-size:12px}
      .lv-stat strong{display:block;font-size:27px;margin-top:7px;color:#fff}
      .lv-library{
        padding:22px;border:1px solid #ffffff12;
        border-radius:18px;background:#100f19;margin:0 0 25px;
      }
      .lv-library-head{
        display:flex;justify-content:space-between;align-items:center;
        gap:12px;flex-wrap:wrap;margin-bottom:20px;
      }
      .lv-library-head h3{font-size:20px;margin:0}
      .lv-tabs{display:flex;gap:8px}
      .lv-tab{
        border:1px solid #ffffff16;background:#171421;color:#bcb2ca;
        border-radius:10px;padding:9px 13px;font-weight:800;cursor:pointer;
      }
      .lv-tab.active{background:#703ac0;color:white;border-color:#9b63e8}
      .lv-grid{
        display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:15px;
      }
      .lv-card{
        overflow:hidden;border-radius:13px;background:#191624;
        border:1px solid #ffffff12;min-width:0;
      }
      .lv-card img{
        display:block;width:100%;aspect-ratio:3/4;object-fit:cover;
        background:#242033;
      }
      .lv-card-info{padding:11px}
      .lv-card-title{
        font-size:13px;font-weight:800;color:#f3edff;
        white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
      }
      .lv-card-remove{
        width:100%;margin-top:9px;padding:8px;border-radius:8px;
        background:#352033;border:1px solid #69364f;color:#ffb9cf;
        font-size:11px;font-weight:800;cursor:pointer;
      }
      .lv-empty{
        grid-column:1/-1;text-align:center;padding:35px 15px;
        border:1px dashed #ffffff20;border-radius:13px;color:#a69bb8;
        font-size:13px;line-height:1.7;
      }
      .lv-pages{
        display:flex;justify-content:center;gap:7px;margin-top:20px;
        flex-wrap:wrap;
      }
      .lv-page{
        min-width:36px;height:36px;border-radius:9px;
        border:1px solid #ffffff18;background:#191624;color:#ddd;
        cursor:pointer;font-weight:800;
      }
      .lv-page.active{background:#7942c8;border-color:#a56aff}
      @media(max-width:650px){
        .lv-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
        .lv-profile-hero{padding:22px 17px}
        .lv-profile-identity{gap:13px}
        .lv-profile-identity .avatar{width:72px;height:72px;flex-basis:72px}
        .lv-profile-identity h2{font-size:20px}
        .lv-library{padding:15px}
      }
    `;
    document.head.appendChild(style);
  }

  function createAnimeButtons() {
    const detail = document.querySelector(".detail-head");
    if (!detail || document.querySelector(".lv-actions")) return;

    const area = document.createElement("div");
    area.className = "lv-actions";
    area.innerHTML = `
      <button type="button" class="lv-action" id="lv-watched">
        ✓ İzledim
      </button>
      <button type="button" class="lv-action" id="lv-favorite">
        ♡ Favorilere Ekle
      </button>
      <div class="lv-library-message" id="lv-action-message"></div>
    `;

    detail.insertAdjacentElement("afterend", area);

    document.getElementById("lv-watched").addEventListener("click", () => {
      toggleAnime("watched");
    });

    document.getElementById("lv-favorite").addEventListener("click", () => {
      toggleAnime("favorites");
    });
  }

  function updateAnimeButtons() {
    const anime = getAnimeData();

    const watched = currentLibrary.watched.some(x => x.id === anime.id);
    const favorite = currentLibrary.favorites.some(x => x.id === anime.id);

    const watchedButton = document.getElementById("lv-watched");
    const favoriteButton = document.getElementById("lv-favorite");

    if (watchedButton) {
      watchedButton.classList.toggle("active", watched);
      watchedButton.textContent = watched ? "✓ İzlenenlerden Çıkar" : "✓ İzledim";
    }

    if (favoriteButton) {
      favoriteButton.classList.toggle("active", favorite);
      favoriteButton.textContent = favorite ? "♥ Favorilerden Çıkar" : "♡ Favorilere Ekle";
    }
  }

  async function toggleAnime(type) {
    const message = document.getElementById("lv-action-message");
    const buttons = document.querySelectorAll(".lv-action");
    const anime = getAnimeData();

    if (!currentUser) {
      if (message) message.textContent = "Bu özelliği kullanmak için giriş yapmalısın.";
      return;
    }

    buttons.forEach(button => button.disabled = true);

    try {
      const list = currentLibrary[type];
      const exists = list.some(item => item.id === anime.id);

      if (exists) {
        currentLibrary[type] = list.filter(item => item.id !== anime.id);
      } else {
        currentLibrary[type] = [
          anime,
          ...list.filter(item => item.id !== anime.id)
        ];
      }

      await saveLibrary();
      updateAnimeButtons();

      if (message) {
        message.textContent = exists
          ? "Listenden kaldırıldı."
          : "Hesabına başarıyla kaydedildi.";
      }
    } catch (error) {
      try {
        await loadLibrary();
        updateAnimeButtons();
      } catch {}

      if (message) {
        message.textContent = "Kaydedilemedi: " + error.message;
      }
    } finally {
      buttons.forEach(button => button.disabled = false);
    }
  }

  function buildAccountLibrary() {
    const profile = document.getElementById("profile-area");
    if (!profile || document.getElementById("lv-account-library")) return;

    const avatar = document.getElementById("avatar");
    const name = document.getElementById("profile-name");
    const email = document.getElementById("profile-email");
    const editor = profile.querySelector(".profile-editor");

    const hero = document.createElement("section");
    hero.className = "lv-profile-hero";
    hero.id = "lv-profile-hero";

    const identity = document.createElement("div");
    identity.className = "lv-profile-identity";
    hero.appendChild(identity);

    if (avatar) identity.appendChild(avatar);

    const text = document.createElement("div");
    if (name) text.appendChild(name);
    if (email) text.appendChild(email);

    const tag = document.createElement("span");
    tag.className = "lv-member-tag";
    tag.textContent = "LORDVERSE ÜYESİ";
    text.appendChild(tag);
    identity.appendChild(text);

    profile.insertBefore(hero, profile.firstChild);

    const section = document.createElement("section");
    section.className = "lv-account-library";
    section.id = "lv-account-library";
    section.innerHTML = `
      <div class="lv-stats">
        <div class="lv-stat">
          <span>İzlenen Anime</span>
          <strong id="lv-watched-count">0</strong>
        </div>
        <div class="lv-stat">
          <span>Favoriler</span>
          <strong id="lv-favorite-count">0</strong>
        </div>
      </div>
      <div class="lv-library">
        <div class="lv-library-head">
          <h3>Anime Koleksiyonum</h3>
          <div class="lv-tabs">
            <button class="lv-tab active" data-tab="watched">İzlenenler</button>
            <button class="lv-tab" data-tab="favorites">Favoriler</button>
          </div>
        </div>
        <div class="lv-grid" id="lv-anime-grid"></div>
        <div class="lv-pages" id="lv-anime-pages"></div>
      </div>
    `;

    if (editor) {
      profile.insertBefore(section, editor);
    } else {
      profile.appendChild(section);
    }

    section.querySelectorAll(".lv-tab").forEach(button => {
      button.addEventListener("click", () => {
        activeTab = button.dataset.tab;
        currentPage = 1;
        renderAccountLibrary();
      });
    });
  }

  function renderAccountLibrary() {
    const watchedCount = document.getElementById("lv-watched-count");
    const favoriteCount = document.getElementById("lv-favorite-count");
    const grid = document.getElementById("lv-anime-grid");
    const pages = document.getElementById("lv-anime-pages");

    if (!grid || !pages) return;

    if (watchedCount) watchedCount.textContent = currentLibrary.watched.length;
    if (favoriteCount) favoriteCount.textContent = currentLibrary.favorites.length;

    document.querySelectorAll(".lv-tab").forEach(button => {
      button.classList.toggle("active", button.dataset.tab === activeTab);
    });

    const list = currentLibrary[activeTab] || [];
    const pageCount = Math.max(1, Math.ceil(list.length / PAGE_SIZE));

    currentPage = Math.min(currentPage, pageCount);

    const start = (currentPage - 1) * PAGE_SIZE;
    const visible = list.slice(start, start + PAGE_SIZE);

    if (!visible.length) {
      grid.innerHTML = `
        <div class="lv-empty">
          ${activeTab === "watched"
            ? "Henüz izlediğin anime yok.<br>Anime sayfasından İzledim butonuna basabilirsin."
            : "Henüz favori animen yok.<br>Beğendiğin animeleri Favorilere Ekle butonuyla kaydedebilirsin."}
        </div>
      `;
    } else {
      grid.innerHTML = visible.map(item => `
        <article class="lv-card">
          <img src="${escapeHTML(item.poster)}" alt="${escapeHTML(item.title)}"
               loading="lazy" onerror="this.style.visibility='hidden'">
          <div class="lv-card-info">
            <div class="lv-card-title" title="${escapeHTML(item.title)}">
              ${escapeHTML(item.title)}
            </div>
            <button class="lv-card-remove"
                    data-id="${escapeHTML(item.id)}">
              Listeden Çıkar
            </button>
          </div>
        </article>
      `).join("");
    }

    grid.querySelectorAll(".lv-card-remove").forEach(button => {
      button.addEventListener("click", async () => {
        const id = button.dataset.id;
        currentLibrary[activeTab] =
          currentLibrary[activeTab].filter(item => item.id !== id);

        try {
          await saveLibrary();
          renderAccountLibrary();
        } catch (error) {
          alert("Değişiklik kaydedilemedi: " + error.message);
          await loadLibrary();
          renderAccountLibrary();
        }
      });
    });

    pages.innerHTML = "";

    if (pageCount > 1) {
      for (let i = 1; i <= pageCount; i++) {
        const button = document.createElement("button");
        button.className = "lv-page" + (i === currentPage ? " active" : "");
        button.textContent = i;
        button.addEventListener("click", () => {
          currentPage = i;
          renderAccountLibrary();
        });
        pages.appendChild(button);
      }
    }
  }

  async function initialize() {
    addStyles();

    if (isAnimePage) {
      createAnimeButtons();

      try {
        await loadLibrary();
        updateAnimeButtons();
      } catch (error) {
        currentUser = null;
      }
    }

    if (isAccountPage) {
      buildAccountLibrary();

      const profile = document.getElementById("profile-area");

      const observer = new MutationObserver(async () => {
        if (!profile.classList.contains("hidden")) {
          try {
            await loadLibrary();
            renderAccountLibrary();
          } catch (error) {
            console.error("Koleksiyon yüklenemedi:", error);
          }
        }
      });

      observer.observe(profile, {
        attributes: true,
        attributeFilter: ["class"]
      });

      if (!profile.classList.contains("hidden")) {
        try {
          await loadLibrary();
          renderAccountLibrary();
        } catch (error) {
          console.error("Koleksiyon yüklenemedi:", error);
        }
      }
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize);
  } else {
    initialize();
  }
})();
