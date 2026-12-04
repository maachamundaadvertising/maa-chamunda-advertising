
/* ============================================================
   DEWAS TIMES - RESPONSIVE MENU + AUTOMATIC NEWS FEED
   WordPress REST API + RSS Fallback
   ============================================================ */

(() => {
  "use strict";

  const CONFIG = {
    siteUrl: "https://dewastimes.com/",
    apiUrl: "https://dewastimes.com/wp-json/wp/v2/posts?per_page=10&_embed=1&orderby=date&order=desc",
    rssUrl: "https://dewastimes.com/feed/",
    rssProxy: "https://api.rss2json.com/v1/api.json?rss_url=",
    refreshMs: 10 * 60 * 1000,
    cacheKey: "dewas-times-news-cache-v2",
    cacheDurationMs: 6 * 60 * 60 * 1000,
    requestTimeoutMs: 12000,
    maxStories: 8
  };

  const elements = {
    menuButton: document.querySelector(".menu-toggle"),
    navigation: document.getElementById("primary-navigation"),
    layout: document.getElementById("news-feed-layout"),
    side: document.getElementById("news-feed-side"),
    more: document.getElementById("news-feed-more"),
    status: document.getElementById("news-feed-status"),
    refresh: document.getElementById("news-refresh"),
    ticker: document.querySelector(".dt-breaking-text"),
    year: document.getElementById("current-year")
  };

  const state = {
    loading: false,
    lastSuccessfulUpdate: null
  };

  if (elements.year) {
    elements.year.textContent = String(new Date().getFullYear());
  }

  /* ============================================================
     1. RESPONSIVE MOBILE NAVIGATION
     ============================================================ */

  function setMenuOpen(isOpen) {
    const { menuButton, navigation } = elements;

    if (!menuButton || !navigation) return;

    navigation.classList.toggle("is-open", isOpen);

    menuButton.setAttribute("aria-expanded", String(isOpen));

    menuButton.setAttribute(
      "aria-label",
      isOpen ? "Close navigation" : "Open navigation"
    );

    menuButton.innerHTML = isOpen
      ? '<i class="fa-solid fa-xmark" aria-hidden="true"></i>'
      : '<i class="fa-solid fa-bars" aria-hidden="true"></i>';
  }

  if (elements.menuButton && elements.navigation) {

    elements.menuButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();

      setMenuOpen(
        elements.menuButton.getAttribute("aria-expanded") !== "true"
      );
    });

    // Close menu after clicking a navigation link
    elements.navigation.addEventListener("click", (event) => {
      if (event.target.closest("a")) {
        setMenuOpen(false);
      }
    });

    // Close menu when clicking outside
    document.addEventListener("pointerdown", (event) => {

      const isMobile = window.matchMedia("(max-width: 900px)").matches;

      if (
        isMobile &&
        elements.navigation.classList.contains("is-open") &&
        !elements.navigation.contains(event.target) &&
        !elements.menuButton.contains(event.target)
      ) {
        setMenuOpen(false);
      }

    });

    // Close menu with Escape key
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    });

    // Close menu when switching to desktop size
    window.addEventListener("resize", () => {

      if (!window.matchMedia("(max-width: 900px)").matches) {
        setMenuOpen(false);
      }

    }, { passive: true });

  }


  /* ============================================================
     2. SHARED HELPER FUNCTIONS
     ============================================================ */

  function makeElement(tag, className, text) {

    const node = document.createElement(tag);

    if (className) {
      node.className = className;
    }

    if (text !== undefined && text !== null) {
      node.textContent = text;
    }

    return node;
  }


  // Remove HTML tags from news descriptions
  function stripHtml(value) {

    const parser = new DOMParser();

    const doc = parser.parseFromString(
      String(value || ""),
      "text/html"
    );

    return (doc.body.textContent || "")
      .replace(/\s+/g, " ")
      .trim();
  }


  // Only allow original Dewas Times article links
  function safeStoryUrl(value) {

    try {

      const url = new URL(value, CONFIG.siteUrl);

      const host = url.hostname.toLowerCase();

      if (
        url.protocol === "https:" &&
        (
          host === "dewastimes.com" ||
          host.endsWith(".dewastimes.com")
        )
      ) {
        return url.href;
      }

    } catch (_) {}

    return CONFIG.siteUrl;
  }


  // Validate news images
  function safeImageUrl(value) {

    try {

      const url = new URL(value);

      if (url.protocol === "https:") {
        return url.href;
      }

    } catch (_) {}

    return "";
  }


  // Format published date
  function formatDate(value) {

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "Latest update";
    }

    return date.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric"
    });
  }


  // Current update time
  function formatTime(value = new Date()) {

    return value.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit"
    });

  }


  // Fetch JSON with timeout and error handling
  async function fetchJson(url) {

    const controller = new AbortController();

    const timer = window.setTimeout(
      () => controller.abort(),
      CONFIG.requestTimeoutMs
    );

    try {

      const response = await fetch(url, {
        method: "GET",
        mode: "cors",
        cache: "no-store",
        headers: {
          Accept: "application/json"
        },
        signal: controller.signal
      });

      if (!response.ok) {
        throw new Error(`Request failed (${response.status})`);
      }

      return await response.json();

    } finally {

      window.clearTimeout(timer);

    }

  }


  /* ============================================================
     3. WORDPRESS REST API NEWS
     ============================================================ */

  function getWordPressImage(post) {

    const embedded = post && post._embedded;

    const featured = embedded && embedded["wp:featuredmedia"];

    const media = Array.isArray(featured)
      ? featured[0]
      : null;

    if (!media) {
      return safeImageUrl(
        post && post.jetpack_featured_media_url
      );
    }

    const sizes =
      media.media_details &&
      media.media_details.sizes;

    const selected = sizes && (
      sizes.medium_large ||
      sizes.large ||
      sizes.full
    );

    return safeImageUrl(
      (selected && selected.source_url) ||
      media.source_url ||
      ""
    );

  }


  function getWordPressCategories(post) {

    const terms =
      post &&
      post._embedded &&
      post._embedded["wp:term"];

    if (!Array.isArray(terms)) return [];

    return terms.flat()
      .filter(term =>
        term &&
        term.taxonomy === "category" &&
        term.name
      )
      .map(term => term.name);

  }


  function mapWordPressPosts(posts) {

    return posts.map(post => ({

      title: stripHtml(
        post && post.title && post.title.rendered
      ),

      description: stripHtml(
        post && post.excerpt && post.excerpt.rendered
      ),

      link: safeStoryUrl(
        post && post.link
      ),

      date: post && (
        post.date ||
        post.date_gmt
      ),

      categories: getWordPressCategories(post),

      image: getWordPressImage(post)

    })).filter(story => story.title && story.link);

  }


  /* ============================================================
     4. RSS FALLBACK NEWS
     ============================================================ */

  function mapRssItems(items) {

    return items.map(item => ({

      title: stripHtml(
        item && item.title
      ),

      description: stripHtml(
        item && (
          item.description ||
          item.content
        )
      ),

      link: safeStoryUrl(
        item && item.link
      ),

      date: item && item.pubDate,

      categories:
        Array.isArray(item && item.categories)
          ? item.categories
          : [],

      image: safeImageUrl(
        item && (
          item.thumbnail ||
          (item.enclosure && item.enclosure.link)
        )
      )

    })).filter(story => story.title && story.link);

  }


  // WordPress API first, RSS converter second
  async function getLatestStories() {

    // Primary: official WordPress REST API
    try {

      const posts = await fetchJson(CONFIG.apiUrl);

      if (Array.isArray(posts) && posts.length) {

        const stories = mapWordPressPosts(posts);

        if (stories.length) {

          return {
            stories,
            source: "Dewas Times WordPress feed"
          };

        }

      }

      throw new Error(
        "WordPress feed returned no usable stories."
      );

    } catch (primaryError) {

      console.warn(
        "WordPress news API unavailable; trying RSS fallback.",
        primaryError
      );

    }

    // Fallback: RSS feed via RSS2JSON
    const proxyUrl =
      CONFIG.rssProxy +
      encodeURIComponent(CONFIG.rssUrl);

    const rss = await fetchJson(proxyUrl);

    if (
      rss &&
      rss.status === "ok" &&
      Array.isArray(rss.items)
    ) {

      const stories = mapRssItems(rss.items);

      if (stories.length) {

        return {
          stories,
          source: "Dewas Times RSS feed"
        };

      }

    }

    throw new Error(
      "Both WordPress API and RSS fallback were unavailable."
    );

  }


  /* ============================================================
     5. NEWS STORY RENDERING
     ============================================================ */

  function categoryName(story) {

    return (
      story.categories &&
      story.categories.length
    )
      ? String(story.categories[0])
      : "Dewas News";

  }


  // Add news image
  function addImage(card, story) {

    const src = safeImageUrl(story.image);

    if (!src) return;

    const image = makeElement(
      "img",
      "news-feed-image"
    );

    image.src = src;
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";

    image.addEventListener(
      "error",
      () => image.remove(),
      { once: true }
    );

    card.prepend(image);

  }


  // Add clickable headline
  function addHeadline(parent, tagName, story) {

    const heading = makeElement(tagName);

    const link = makeElement(
      "a",
      "news-headline-link",
      story.title
    );

    link.href = safeStoryUrl(story.link);
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    heading.appendChild(link);

    parent.appendChild(heading);

  }


  // Add Read Story link
  function addStoryLink(
    parent,
    story,
    label,
    className = ""
  ) {

    const link = makeElement(
      "a",
      className,
      label
    );

    link.href = safeStoryUrl(story.link);
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    link.append(" ");

    link.appendChild(
      makeElement(
        "i",
        "fa-solid fa-arrow-right"
      )
    );

    parent.appendChild(link);

  }


  /* ============================================================
     6. FEATURED NEWS CARD
     ============================================================ */

  function createFeatured(story) {

    const card = makeElement(
      "article",
      "dt-featured"
    );

    addImage(card, story);

    card.appendChild(
      makeElement(
        "div",
        "dt-date",
        `${categoryName(story)} • ${formatDate(story.date)}`
      )
    );

    addHeadline(
      card,
      "h2",
      story
    );

    if (story.description) {

      const summary = story.description.slice(0, 260);

      card.appendChild(
        makeElement(
          "p",
          "",
          summary +
          (story.description.length > 260 ? "…" : "")
        )
      );

    }

    addStoryLink(
      card,
      story,
      "Read full story",
      "dt-read"
    );

    return card;

  }


  /* ============================================================
     7. SIDE NEWS CARDS
     ============================================================ */

  function createSideCard(story) {

    const card = makeElement(
      "article",
      "dt-side-card"
    );

    addImage(card, story);

    card.appendChild(
      makeElement(
        "div",
        "dt-date",
        `${categoryName(story)} • ${formatDate(story.date)}`
      )
    );

    addHeadline(
      card,
      "h3",
      story
    );

    if (story.description) {

      const summary = story.description.slice(0, 150);

      card.appendChild(
        makeElement(
          "p",
          "",
          summary +
          (story.description.length > 150 ? "…" : "")
        )
      );

    }

    addStoryLink(
      card,
      story,
      "Read story"
    );

    return card;

  }


  /* ============================================================
     8. SMALL NEWS CARDS
     ============================================================ */

  function createSmallCard(story) {

    const card = makeElement(
      "article",
      "dt-story"
    );

    const body = makeElement(
      "div",
      "dt-story-body"
    );

    body.appendChild(
      makeElement(
        "span",
        "dt-story-tag",
        categoryName(story)
      )
    );

    addHeadline(
      body,
      "h3",
      story
    );

    if (story.description) {

      const summary = story.description.slice(0, 125);

      body.appendChild(
        makeElement(
          "p",
          "",
          summary +
          (story.description.length > 125 ? "…" : "")
        )
      );

    }

    addStoryLink(
      body,
      story,
      "Read full story"
    );

    card.appendChild(body);

    addImage(card, story);

    return card;

  }


  /* ============================================================
     9. REMOVE DUPLICATE STORIES
     ============================================================ */

  function uniqueStories(input) {

    const seen = new Set();

    const output = [];

    for (const story of input) {

      const link = safeStoryUrl(story.link);

      if (
        !story.title ||
        !link ||
        seen.has(link)
      ) {
        continue;
      }

      seen.add(link);

      output.push({
        ...story,
        link
      });

      if (output.length >= CONFIG.maxStories) {
        break;
      }

    }

    return output;

  }


  /* ============================================================
     10. DISPLAY ALL NEWS
     ============================================================ */

  function renderNews(input) {

    const stories = uniqueStories(input);

    if (!stories.length) {
      throw new Error(
        "No usable Dewas Times stories were found."
      );
    }

    elements.layout.replaceChildren();

    elements.side.replaceChildren();

    elements.more.replaceChildren();

    elements.layout.setAttribute(
      "aria-busy",
      "false"
    );

    // Main featured news
    elements.layout.appendChild(
      createFeatured(stories[0])
    );

    // Two side news cards
    stories.slice(1, 3).forEach(story => {

      elements.side.appendChild(
        createSideCard(story)
      );

    });

    // Remaining news cards
    stories.slice(3).forEach(story => {

      elements.more.appendChild(
        createSmallCard(story)
      );

    });

    // Breaking news ticker
    if (elements.ticker) {

      elements.ticker.textContent =
        `Latest from Dewas: ${stories[0].title}`;

    }

  }


  /* ============================================================
     11. LOCAL NEWS CACHE
     ============================================================ */

  function readCache() {

    try {

      const cache = JSON.parse(
        localStorage.getItem(CONFIG.cacheKey) || "null"
      );

      if (
        !cache ||
        !Array.isArray(cache.stories) ||
        !cache.savedAt
      ) {
        return null;
      }

      if (
        Date.now() - cache.savedAt >
        CONFIG.cacheDurationMs
      ) {
        return null;
      }

      return cache;

    } catch (_) {

      return null;

    }

  }


  function saveCache(stories) {

    try {

      localStorage.setItem(
        CONFIG.cacheKey,
        JSON.stringify({
          stories,
          savedAt: Date.now()
        })
      );

    } catch (_) {

      // Storage can be unavailable in private browsing.
      // Live news feed will continue working.

    }

  }


  /* ============================================================
     12. NEWS ERROR MESSAGE
     ============================================================ */

  function showUnavailable() {

    elements.layout.replaceChildren();

    elements.side.replaceChildren();

    elements.more.replaceChildren();

    elements.layout.setAttribute(
      "aria-busy",
      "false"
    );

    const panel = makeElement(
      "div",
      "news-feed-empty"
    );

    panel.appendChild(
      makeElement(
        "strong",
        "",
        "Live headlines are temporarily unavailable."
      )
    );

    panel.appendChild(
      makeElement(
        "p",
        "",
        "The live news feed could not be reached from this browser. Please open the official Dewas Times portal for current reports."
      )
    );

    const link = makeElement(
      "a",
      "",
      "Open Dewas Times website"
    );

    link.href = CONFIG.siteUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    panel.appendChild(link);

    elements.layout.appendChild(panel);

  }


  /* ============================================================
     13. MAIN NEWS LOADER
     ============================================================ */

  async function loadNews(manual = false) {

    if (
      state.loading ||
      !elements.layout ||
      !elements.side ||
      !elements.more
    ) {
      return;
    }

    state.loading = true;

    if (elements.refresh) {

      elements.refresh.disabled = true;

      elements.refresh.classList.add(
        "is-loading"
      );

    }

    if (elements.status) {

      elements.status.textContent = manual
        ? "Refreshing latest headlines…"
        : "Checking latest headlines…";

    }

    try {

      const result = await getLatestStories();

      renderNews(result.stories);

      saveCache(result.stories);

      state.lastSuccessfulUpdate = new Date();

      if (elements.status) {

        elements.status.textContent =
          `Updated ${formatTime(state.lastSuccessfulUpdate)} • Source: ${result.source}`;

      }

    } catch (error) {

      console.error(
        "Dewas Times feed error:",
        error
      );

      const cached = readCache();

      if (
        cached &&
        cached.stories.length
      ) {

        renderNews(cached.stories);

        if (elements.status) {

          elements.status.textContent =
            `Showing saved headlines • Live feed unavailable • Last saved ${formatTime(new Date(cached.savedAt))}`;

        }

      } else {

        showUnavailable();

        if (elements.status) {

          elements.status.textContent =
            "Live feed unavailable • Please open the official Dewas Times portal.";

        }

      }

    } finally {

      state.loading = false;

      if (elements.refresh) {

        elements.refresh.disabled = false;

        elements.refresh.classList.remove(
          "is-loading"
        );

      }

    }

  }


  /* ============================================================
     14. MANUAL REFRESH BUTTON
     ============================================================ */

  if (elements.refresh) {

    elements.refresh.addEventListener(
      "click",
      () => loadNews(true)
    );

  }


  /* ============================================================
     15. LOAD CACHED NEWS FIRST
     ============================================================ */

  const cached = readCache();

  if (
    cached &&
    cached.stories.length
  ) {

    try {

      renderNews(cached.stories);

      if (elements.status) {

        elements.status.textContent =
          "Showing saved headlines • Checking for new stories…";

      }

    } catch (_) {

      // Ignore invalid cache.
      // Fresh request will replace it.

    }

  }


  /* ============================================================
     16. LOAD NEWS IMMEDIATELY
     ============================================================ */

  loadNews(false);


  /* ============================================================
     17. AUTOMATIC NEWS REFRESH EVERY 10 MINUTES
     ============================================================ */

  window.setInterval(() => {

    if (
      document.visibilityState === "visible"
    ) {

      loadNews(false);

    }

  }, CONFIG.refreshMs);


})();
