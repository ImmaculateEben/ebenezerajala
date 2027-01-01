// Shared layer for the warm design. main.js loads the content and fires "ea:content";
// this module draws the homepage sections main.js has no renderer for, and adds motion on every page.
import { escapeHtml as esc } from "./security.js?v=20260407";

const TONES = ["blue", "orange", "gold", "green", "berry"];
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const tone = (i) => TONES[i % TONES.length];

// The icon font is only needed for data-driven icons, so it loads without blocking the first paint.
const iconFont = document.createElement("link");
iconFont.rel = "stylesheet";
iconFont.href = "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css";
document.head.appendChild(iconFont);

const rendered = new Map();
function renderOnce(key, data, draw) {
  const signature = JSON.stringify(data ?? null);
  if (rendered.get(key) === signature) return;
  rendered.set(key, signature);
  draw(data);
}

// Each card shows a few items; the rest are a link away on the skills page, so the cards stay short.
const SKILL_ITEMS_SHOWN = 4;

function renderSkillCards(technical) {
  const grid = document.getElementById("home-skill-cards");
  if (!grid) return;
  const cards = technical
    .map((cat, i) => {
      const all = cat.items || [];
      const extra = all.length - SKILL_ITEMS_SHOWN;
      const items = all.slice(0, SKILL_ITEMS_SHOWN).map((item) => `<li>${esc(item)}</li>`).join("");
      const more = extra > 0 ? `<li class="more"><a href="/skills">+${extra} more</a></li>` : "";
      return `<article class="scard tone-${tone(i)}">
        <div class="spot" aria-hidden="true"><i class="${esc(cat.icon || "fa-solid fa-code")}"></i></div>
        <h3>${esc(cat.category)}</h3>
        <ul class="mini-pills">${items}${more}</ul>
      </article>`;
    })
    .join("");
  grid.innerHTML = `<div class="strack"><div class="sgroup">${cards}</div></div>`;
  grid.dataset.count = String(technical.length);
  setupSkillStrip(grid);
}

// The "What I do" cards: when there are more than fit, the strip moves on one card at a time in an
// endless loop. It moves the strip's own scroll position, so people can still swipe or drag it, and
// it comes to rest on a whole card when they let go. It pauses on hover, focus and touch, and picks
// up again a moment after someone lets go.
const SKILL_REST_MS = 3500; // how long the cards rest before moving on
const SKILL_SLIDE_MS = 700; // how long moving on by one card takes
const SKILL_SETTLE_MS = 380; // how long coming to rest on a card takes after a swipe
const SKILL_RESUME_MS = 2500;
const DRAG_THRESHOLD = 5; // pixels a mouse must move before a press counts as a drag

// Touch and trackpads scroll the strip natively; a mouse needs click and drag. A quick flick glides on
// for a moment, and a drag never counts as a click on a link inside the strip. `wrap` (when the strip
// loops) keeps the position within one set of cards, so dragging never reaches an end.
function enableDragScroll(grid, wrap) {
  let pressed = false;
  let dragging = false;
  let dragged = false;
  let startX = 0;
  let startScroll = 0;
  let lastX = 0;
  let lastTime = 0;
  let velocity = 0; // scroll pixels per millisecond
  let glide = 0;

  const place = (x) => {
    const target = wrap ? wrap(x) : x;
    grid.scrollLeft = Math.round(target);
    return target - x; // how far wrapping moved it
  };
  const onDown = (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    cancelAnimationFrame(glide);
    pressed = true;
    dragging = false;
    dragged = false;
    startX = lastX = e.clientX;
    startScroll = grid.scrollLeft;
    lastTime = e.timeStamp;
    velocity = 0;
  };
  const onMove = (e) => {
    if (!pressed) return;
    const dx = e.clientX - startX;
    if (!dragging) {
      if (Math.abs(dx) < DRAG_THRESHOLD) return;
      dragging = dragged = true;
      grid.setPointerCapture(e.pointerId);
      grid.classList.add("is-dragging");
      window.getSelection()?.removeAllRanges();
    }
    const dt = e.timeStamp - lastTime;
    if (dt > 0) velocity = 0.8 * ((lastX - e.clientX) / dt) + 0.2 * velocity;
    lastX = e.clientX;
    lastTime = e.timeStamp;
    startScroll += place(startScroll - dx);
  };
  const onUp = (e) => {
    if (!pressed) return;
    pressed = false;
    if (!dragging) return;
    dragging = false;
    grid.classList.remove("is-dragging");
    if (grid.hasPointerCapture(e.pointerId)) grid.releasePointerCapture(e.pointerId);
    if (reduceMotion || e.timeStamp - lastTime > 80) return; // the mouse had stopped before letting go
    let v = velocity;
    let x = grid.scrollLeft;
    let prev = performance.now();
    const coast = (now) => {
      const dt = Math.min(now - prev, 64);
      prev = now;
      v *= Math.pow(0.94, dt / 16);
      if (Math.abs(v) < 0.02) return;
      x += v * dt;
      x += place(x);
      glide = requestAnimationFrame(coast);
    };
    glide = requestAnimationFrame(coast);
  };
  // After a drag, the click that ends it must not open a link in the strip.
  const onClick = (e) => {
    if (!dragged) return;
    dragged = false;
    e.preventDefault();
    e.stopPropagation();
  };
  const noNativeDrag = (e) => e.preventDefault(); // links would otherwise be dragged out as a ghost image

  grid.classList.add("is-draggable");
  grid.addEventListener("pointerdown", onDown);
  grid.addEventListener("pointermove", onMove);
  grid.addEventListener("pointerup", onUp);
  grid.addEventListener("pointercancel", onUp);
  grid.addEventListener("click", onClick, true);
  grid.addEventListener("dragstart", noNativeDrag);
  return () => {
    cancelAnimationFrame(glide);
    grid.classList.remove("is-draggable", "is-dragging");
    grid.removeEventListener("pointerdown", onDown);
    grid.removeEventListener("pointermove", onMove);
    grid.removeEventListener("pointerup", onUp);
    grid.removeEventListener("pointercancel", onUp);
    grid.removeEventListener("click", onClick, true);
    grid.removeEventListener("dragstart", noNativeDrag);
  };
}

function setupSkillStrip(grid) {
  grid._stopStrip?.();
  const track = grid.querySelector(".strack");
  if (!track) return;
  track.querySelectorAll(".sgroup[aria-hidden]").forEach((copy) => copy.remove());
  const group = track.firstElementChild;
  if (!group) return;
  if (!grid.clientWidth) return; // not laid out yet; the resize pass handles it

  const spacer = parseFloat(getComputedStyle(group).paddingRight) || 0; // the gap before the loop repeats
  const moving = group.offsetWidth - spacer > grid.clientWidth + 1;
  grid.classList.toggle("is-static", !moving);
  if (!moving || reduceMotion) {
    grid.scrollLeft = 0;
    if (moving) {
      // Too wide to fit but not moving on its own: it can still be dragged.
      const stopDrag = enableDragScroll(grid, null);
      grid._stopStrip = () => {
        stopDrag();
        delete grid._stopStrip;
      };
    }
    return;
  }

  // A copy of the cards on each side, so the loop never runs out in either direction. The real cards
  // sit in the middle and the strip rests within them; the copies are hidden from screen readers.
  const makeCopy = () => {
    const copy = group.cloneNode(true);
    copy.setAttribute("aria-hidden", "true");
    copy.querySelectorAll("a").forEach((a) => a.setAttribute("tabindex", "-1"));
    return copy;
  };
  track.insertBefore(makeCopy(), group);
  track.appendChild(makeCopy());
  const left = (el) => el.getBoundingClientRect().left; // exact, where offsetLeft rounds to whole pixels
  const loop = left(group) - left(track.firstElementChild); // one set of cards plus the gap after it
  const cards = group.children;
  const step = cards.length > 1 ? left(cards[1]) - left(cards[0]) : loop; // one card plus the gap
  const inMiddle = (x) => loop + ((((x - loop) % loop) + loop) % loop); // the same spot, within the real cards
  const nearestCard = (x) => loop + Math.round((x - loop) / step) * step;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  let pos = 0;
  let shown = 0;
  let frame = 0;
  let slide = null; // { from, to, start, ms } while the strip is moving on or settling
  let settleTimer = 0;
  let hovering = false;
  let focused = false;
  let touching = false;
  let inView = true;
  let holdUntil = 0;
  let nextAt = performance.now() + SKILL_REST_MS;

  const put = (x) => {
    pos = x;
    grid.scrollLeft = Math.round(x);
    shown = grid.scrollLeft;
  };
  const slideTo = (to, ms) => {
    // Jump to the same spot within the real cards first; nothing visible changes.
    const from = inMiddle(pos);
    to += from - pos;
    put(from);
    if (Math.abs(to - from) < 1) { put(inMiddle(to)); return; }
    slide = { from, to, start: performance.now(), ms };
  };
  put(loop);

  const tick = (now) => {
    frame = requestAnimationFrame(tick);
    if (Math.abs(grid.scrollLeft - shown) > 1) { // someone scrolled it
      slide = null;
      pos = shown = grid.scrollLeft;
      return;
    }
    if (slide) {
      const t = Math.min((now - slide.start) / slide.ms, 1);
      put(slide.from + (slide.to - slide.from) * ease(t));
      if (t === 1) {
        put(inMiddle(slide.to));
        slide = null;
        nextAt = Math.max(nextAt, now + SKILL_REST_MS);
      }
      return;
    }
    if (hovering || focused || touching || !inView || document.hidden || now < holdUntil || now < nextAt) return;
    slideTo(nearestCard(pos) + step, SKILL_SLIDE_MS);
  };

  // After a swipe, drag or trackpad scroll, come to rest on the nearest whole card.
  const settle = () => {
    if (touching || grid.classList.contains("is-dragging")) {
      settleTimer = setTimeout(settle, 120);
      return;
    }
    pos = grid.scrollLeft;
    slideTo(nearestCard(pos), SKILL_SETTLE_MS);
  };
  const hold = () => { holdUntil = performance.now() + SKILL_RESUME_MS; };
  const settleSoon = () => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, 140);
  };
  const onScroll = () => {
    if (Math.abs(grid.scrollLeft - shown) <= 1) return; // the strip's own movement
    slide = null;
    hold();
    settleSoon();
  };
  const onEnter = (e) => { if (e.pointerType === "mouse") hovering = true; };
  const onLeave = (e) => {
    if (e.pointerType !== "mouse") return;
    hovering = false;
    nextAt = Math.max(nextAt, performance.now() + SKILL_REST_MS / 2);
  };
  const onTouchStart = () => { touching = true; hold(); };
  const onTouchEnd = () => { touching = false; hold(); settleSoon(); };
  const onFocus = () => { focused = true; };
  const onBlur = () => { focused = false; };
  const seen = new IntersectionObserver(([entry]) => {
    // Coming back into view, the cards rest a moment before moving on.
    if (entry.isIntersecting && !inView) nextAt = performance.now() + SKILL_REST_MS;
    inView = entry.isIntersecting;
  });

  grid.addEventListener("pointerenter", onEnter);
  grid.addEventListener("pointerleave", onLeave);
  grid.addEventListener("pointerdown", hold);
  grid.addEventListener("touchstart", onTouchStart, { passive: true });
  grid.addEventListener("touchend", onTouchEnd, { passive: true });
  grid.addEventListener("touchcancel", onTouchEnd, { passive: true });
  grid.addEventListener("wheel", hold, { passive: true });
  grid.addEventListener("scroll", onScroll, { passive: true });
  grid.addEventListener("focusin", onFocus);
  grid.addEventListener("focusout", onBlur);
  seen.observe(grid);
  frame = requestAnimationFrame(tick);
  const stopDrag = enableDragScroll(grid, inMiddle);

  grid._stopStrip = () => {
    cancelAnimationFrame(frame);
    clearTimeout(settleTimer);
    stopDrag();
    seen.disconnect();
    grid.removeEventListener("pointerenter", onEnter);
    grid.removeEventListener("pointerleave", onLeave);
    grid.removeEventListener("pointerdown", hold);
    grid.removeEventListener("touchstart", onTouchStart);
    grid.removeEventListener("touchend", onTouchEnd);
    grid.removeEventListener("touchcancel", onTouchEnd);
    grid.removeEventListener("wheel", hold);
    grid.removeEventListener("scroll", onScroll);
    grid.removeEventListener("focusin", onFocus);
    grid.removeEventListener("focusout", onBlur);
    delete grid._stopStrip;
  };
}

function initSkillStrip() {
  const grid = document.getElementById("home-skill-cards");
  if (!grid) return;
  let timer = 0;
  let width = window.innerWidth;
  window.addEventListener("resize", () => {
    // Phones fire resize when the address bar slides; only a width change needs a new layout.
    if (window.innerWidth === width) return;
    width = window.innerWidth;
    clearTimeout(timer);
    timer = setTimeout(() => setupSkillStrip(grid), 200);
  });
  // Card widths settle once the web fonts arrive.
  document.fonts?.ready.then(() => setupSkillStrip(grid));
}

function renderExperiencePath(experience) {
  const path = document.getElementById("home-experience-path");
  if (!path) return;
  // The home page shows the three most recent roles; the Experience page lists them all.
  const items = experience.slice(0, 3);
  const currentIndex = Math.max(0, items.findIndex((x) => /current|present/i.test(`${x.badge} ${x.date}`)));
  path.innerHTML = items
    .map((x, i) => {
      const featured = i === currentIndex;
      const bullets = featured
        ? `<ul class="wbl">${(x.bullets || [])
            .slice(0, 3)
            .map((b) => `<li><svg class="ic" aria-hidden="true"><use href="#i-check"/></svg><span>${esc(b)}</span></li>`)
            .join("")}</ul>`
        : "";
      const badge = x.badge ? `<span class="pbadge">${esc(x.badge)}</span>` : "";
      const meta = [x.company, x.type].filter(Boolean).map(esc).join(" · ");
      return `<li class="pstep${featured ? " feat" : ""} reveal delay-${Math.min(i + 1, 4)}">
        <span class="pnum" aria-hidden="true">${i + 1}</span>
        <div class="pbody">
          <div class="pmeta"><span class="pdate">${esc(x.date)}</span>${badge}</div>
          <h3>${esc(x.role)}</h3>
          <p class="pco">${meta}</p>
          ${bullets}
        </div>
      </li>`;
    })
    .join("");
}

function decorateTestimonials() {
  const grid = document.getElementById("home-testimonials-grid");
  if (!grid) return;
  const cards = grid.querySelectorAll(".testimonial-card");
  grid.style.setProperty("--cols", String(cards.length <= 4 ? Math.max(cards.length, 1) : 3));
  cards.forEach((card, i) => {
    const meta = card.querySelector(".testimonial-meta");
    if (!meta || meta.querySelector(".t-av")) return;
    const name = meta.querySelector("strong")?.textContent || "";
    const initials = name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join("");
    const avatar = document.createElement("span");
    avatar.className = `t-av tone-${tone(i + 1)}`;
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = initials;
    meta.prepend(avatar);
  });
}

// A resume uploaded in the admin replaces the bundled file on every download link.
const RESUME_FILE = "Ebenezer_O._Ajala_Resume.docx";
function applyResumeLinks(profile) {
  let url = String(profile.resumeUrl || "").trim();
  if (!/^https:\/\//i.test(url) && !/^data:application\/[\w.+-]+;base64,/i.test(url)) return;
  if (/\/storage\/v1\/object\/public\//.test(url) && !/[?&]download=/.test(url)) {
    url += (url.includes("?") ? "&" : "?") + "download=" + encodeURIComponent(profile.resumeFileName || "resume");
  }
  document.querySelectorAll(`a[href$="${RESUME_FILE}"], a[data-resume]`).forEach((link) => {
    link.dataset.resume = "";
    link.href = url;
  });
}

function markProjectGrid() {
  const grid = document.getElementById("home-projects-grid");
  if (!grid) return;
  grid.dataset.count = String(grid.querySelectorAll(".project-card:not(.is-clone)").length);
}

// Structured data for the pages whose content comes from the database: the project list and
// each project page. Search engines read it once the page script has run.
function setStructuredData(key, data) {
  let node = document.head.querySelector(`script[data-ld="${key}"]`);
  if (!data) {
    node?.remove();
    return;
  }
  if (!node) {
    node = document.createElement("script");
    node.type = "application/ld+json";
    node.dataset.ld = key;
    document.head.appendChild(node);
  }
  node.textContent = JSON.stringify(data).replace(/</g, "\\u003c");
}

function describeProjects(content, projects) {
  const onList = document.getElementById("projects-container");
  const onDetail = document.getElementById("project-detail");
  if (!onList && !onDetail) return;
  const site = String(content?.settings?.siteUrl || "https://immaculatedesigns.com.ng").replace(/\/+$/, "");
  const published = (projects || []).filter((p) => p && p.title && p.published !== false);
  const paths = window.EA_CONTENT_SNAPSHOT?.paths || {};
  const pageOf = (p) => (paths[p.id] ? `${site}/projects/${paths[p.id]}` : `${site}/project?id=${encodeURIComponent(p.id)}`);
  // The pre-rendered pages already carry this data in their own markup.
  const baked = [...document.head.querySelectorAll('script[type="application/ld+json"]:not([data-ld])')]
    .some((node) => node.textContent.includes(onList ? '"ItemList"' : '"CreativeWork"'));
  if (baked) return;

  if (onList) {
    setStructuredData("projects", published.length ? {
      "@context": "https://schema.org",
      "@type": "ItemList",
      "@id": `${site}/projects#list`,
      name: "Projects by Ebenezer Ajala",
      numberOfItems: published.length,
      itemListElement: published.map((p, i) => ({ "@type": "ListItem", position: i + 1, name: p.title, url: pageOf(p) })),
    } : null);
    return;
  }

  const id = onDetail.dataset.projectId || new URLSearchParams(window.location.search).get("id");
  const project = published.find((p) => p.id === id);
  if (!project) {
    setStructuredData("project", null);
    return;
  }
  const page = pageOf(project);
  const work = {
    "@type": "CreativeWork",
    "@id": `${page}#project`,
    name: project.title,
    headline: project.title,
    mainEntityOfPage: page,
    url: project.url || page,
    creator: { "@id": `${site}/#person` },
  };
  if (project.shortDesc) work.description = project.shortDesc;
  if (project.featuredImage || project.image) work.image = project.featuredImage || project.image;
  if (project.category) work.genre = project.category;
  if (project.tags?.length) work.keywords = project.tags.join(", ");
  setStructuredData("project", {
    "@context": "https://schema.org",
    "@graph": [
      work,
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${site}/` },
          { "@type": "ListItem", position: 2, name: "Projects", item: `${site}/projects` },
          { "@type": "ListItem", position: 3, name: project.title, item: page },
        ],
      },
    ],
  });
}

document.addEventListener("ea:content", (event) => {
  const { content, projects, live } = event.detail || {};
  const profile = content?.profile || {};
  const technical = content?.skills?.technical || [];

  if (live) describeProjects(content, projects);

  renderOnce("skills", technical, renderSkillCards);
  renderOnce("experience", content?.experience || [], renderExperiencePath);

  document.querySelectorAll("[data-years]").forEach((el) => {
    if (profile.yearsExperience) el.textContent = profile.yearsExperience;
  });
  const badge = document.getElementById("availability-badge");
  if (badge) badge.dataset.available = profile.availableForFreelance === false ? "no" : "yes";
  applyResumeLinks(profile);

  if (live) {
    markProjectGrid();
    decorateTestimonials();
  }
});

// Project card tags stay on one line: the category chip holds still and the other tags
// loop sideways, but only when they are too wide for the card.
const TAG_SPEED = 30; // pixels per second
const TAG_GAP = 8; // matches the chip gap in site.css

function buildTagMarquee(row) {
  row.dataset.marquee = "";
  const tags = [...row.children].filter((el) => !el.classList.contains("project-card-category"));
  if (!tags.length) return;
  const viewport = document.createElement("div");
  viewport.className = "tag-marquee";
  const track = document.createElement("div");
  track.className = "tag-track";
  const group = document.createElement("div");
  group.className = "tag-group";
  group.append(...tags);
  track.appendChild(group);
  viewport.appendChild(track);
  row.appendChild(viewport);
}

function sizeTagMarquee(row) {
  const viewport = row.querySelector(".tag-marquee");
  const track = viewport?.firstElementChild;
  const group = track?.firstElementChild;
  if (!group || !viewport.clientWidth) return; // not laid out yet; the next resize pass handles it
  track.querySelectorAll(".tag-group[aria-hidden]").forEach((copy) => copy.remove());
  const scroll = !reduceMotion && group.offsetWidth - TAG_GAP > viewport.clientWidth;
  row.classList.toggle("is-scrolling", scroll);
  if (!scroll) return;
  const copy = group.cloneNode(true);
  copy.setAttribute("aria-hidden", "true");
  track.appendChild(copy);
  track.style.setProperty("--tag-duration", `${Math.max(8, group.offsetWidth / TAG_SPEED).toFixed(1)}s`);
}

function initTagMarquees() {
  const pending = new Set();
  let frame = 0;
  const flush = () => {
    frame = 0;
    pending.forEach(sizeTagMarquee);
    pending.clear();
  };
  const queue = (row) => {
    pending.add(row);
    if (!frame) frame = requestAnimationFrame(flush);
  };
  const scan = (root = document) => {
    root.querySelectorAll(".project-card-tags:not([data-marquee])").forEach((row) => {
      buildTagMarquee(row);
      queue(row);
    });
  };
  const resizeAll = () => document.querySelectorAll(".project-card-tags[data-marquee]").forEach(queue);

  scan();
  // main.js draws cards after load and redraws them when a filter changes.
  new MutationObserver((records) => {
    if (records.some((r) => r.addedNodes.length)) scan();
  }).observe(document.body, { childList: true, subtree: true });
  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resizeAll, 150);
  });
  // Chip widths change once the web fonts arrive.
  document.fonts?.ready.then(resizeAll);
}

// Stat numbers count up from zero the first time they scroll into view.
function countUp(el) {
  const target = el.textContent.trim();
  const match = target.match(/^(\D*)(\d+(?:\.\d+)?)(.*)$/);
  if (!match || reduceMotion) return;
  const [, prefix, digits, suffix] = match;
  const end = parseFloat(digits);
  const decimals = (digits.split(".")[1] || "").length;
  const start = performance.now();
  let written = null;
  const step = (now) => {
    if (written !== null && el.textContent !== written) return; // content was replaced mid-count
    const k = Math.min(1, (now - start) / 1300);
    written = k < 1 ? `${prefix}${(end * (1 - Math.pow(1 - k, 3))).toFixed(decimals)}${suffix}` : target;
    el.textContent = written;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function initCountUps() {
  const nums = document.querySelectorAll("[data-count-up]");
  if (!nums.length || !("IntersectionObserver" in window)) return;
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        observer.unobserve(entry.target);
        countUp(entry.target);
      });
    },
    { threshold: 0.6 }
  );
  nums.forEach((el) => observer.observe(el));
}

// main.js toggles the menu classes; this keeps the button's state readable by assistive tech.
function initMenuState() {
  const burger = document.getElementById("hamburger");
  const links = document.getElementById("navLinks");
  if (!burger || !links) return;
  const sync = () => {
    const open = links.classList.contains("nav-active");
    burger.setAttribute("aria-expanded", String(open));
    burger.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    document.body.classList.toggle("nav-open", open);
  };
  new MutationObserver(sync).observe(links, { attributes: true, attributeFilter: ["class"] });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && links.classList.contains("nav-active")) {
      burger.click();
      burger.focus();
    }
  });
  sync();
}

// Pages that run without main.js (the 404 page) still need a working menu and header shadow.
function initStandaloneNav() {
  const burger = document.getElementById("hamburger");
  const links = document.getElementById("navLinks");
  const bar = document.getElementById("navbar");
  const close = () => {
    links.classList.remove("nav-active");
    burger.classList.remove("toggle");
  };
  if (burger && links) {
    burger.addEventListener("click", () => {
      links.classList.toggle("nav-active");
      burger.classList.toggle("toggle");
    });
    links.querySelectorAll("a").forEach((a) => a.addEventListener("click", close));
    document.addEventListener("click", (event) => {
      if (!burger.contains(event.target) && !links.contains(event.target)) close();
    });
  }
  if (bar) {
    const onScroll = () => bar.classList.toggle("scrolled", window.scrollY > 16);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }
  const path = document.getElementById("error-path");
  if (path) path.textContent = window.location.pathname;
}

// ---- Motion layer: the parts of the motion that need to follow the scroll or the pointer. ----
const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

const TL_MARK = 0.62; // how far down the viewport the drawn experience line reaches
const tlReached = new WeakSet();

// Fills the experience line down to the mark and pops each numbered stop the line has passed.
// The pops are Web Animations, so nothing is written into the list items themselves.
function drawTimelines() {
  const mark = window.innerHeight * TL_MARK;
  document.querySelectorAll(".path, .timeline").forEach((list) => {
    list.classList.add("tl-live");
    const box = list.getBoundingClientRect();
    const [top, bottom] = list.classList.contains("path") ? [30, 40] : [24, 60]; // the line's insets in site.css
    const length = box.height - top - bottom;
    const drawn = length > 0 ? clamp((mark - box.top - top) / length, 0, 1) : 0;
    list.style.setProperty("--tl-p", drawn.toFixed(4));
    list.querySelectorAll(".pnum, .timeline-dot").forEach((dot) => {
      if (tlReached.has(dot)) return;
      const r = dot.getBoundingClientRect();
      if (r.top + r.height / 2 > mark) return;
      tlReached.add(dot);
      dot.animate(
        [
          { scale: 0.62, opacity: 0.5 },
          { scale: 1.16, opacity: 1, offset: 0.6 },
          { scale: 1, opacity: 1 },
        ],
        { duration: 520, easing: "cubic-bezier(.3,.7,.3,1)", fill: "forwards" }
      );
    });
  });
}

// One scroll listener drives the progress line under the menu and the experience line.
function initScrollMotion() {
  const bar = document.getElementById("navbar");
  let line = null;
  if (bar) {
    line = document.createElement("span");
    line.className = "scroll-progress";
    line.setAttribute("aria-hidden", "true");
    bar.append(line);
  }
  let frame = 0;
  const update = () => {
    frame = 0;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    if (line) line.style.setProperty("--sp", max > 0 ? clamp(window.scrollY / max, 0, 1).toFixed(4) : "0");
    if (!reduceMotion) drawTimelines();
  };
  const queue = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  window.addEventListener("scroll", queue, { passive: true });
  window.addEventListener("resize", queue);
  // main.js redraws the lists when the live content arrives, which changes their height.
  document.addEventListener("ea:content", () => {
    queue();
    setTimeout(queue, 400);
  });
  update();
}

// On wide screens the menu highlight glides to the link under the pointer, then back to the current page.
function initNavIndicator() {
  const links = document.getElementById("navLinks");
  if (!links || reduceMotion) return;
  const wide = window.matchMedia("(min-width: 1101px)");
  const pill = document.createElement("span");
  pill.className = "nav-ind";
  pill.setAttribute("aria-hidden", "true");
  links.prepend(pill);
  const items = [...links.querySelectorAll(".nav-link:not(.nav-panel-cta)")];
  const current = () => items.find((a) => a.classList.contains("active")) || null;
  const setBox = (link) => {
    pill.style.setProperty("--x", `${link.offsetLeft}px`);
    pill.style.setProperty("--y", `${link.offsetTop}px`);
    pill.style.setProperty("--w", `${link.offsetWidth}px`);
    pill.style.setProperty("--h", `${link.offsetHeight}px`);
  };
  const moveTo = (link) => {
    if (!wide.matches) return;
    if (!link) {
      links.classList.add("ind-hidden");
      return;
    }
    if (links.classList.contains("ind-hidden")) {
      // Coming out of hiding: appear in place instead of sliding in from wherever it last was.
      links.classList.remove("ind-anim");
      setBox(link);
      void pill.offsetWidth;
      links.classList.add("ind-anim");
      links.classList.remove("ind-hidden");
      return;
    }
    setBox(link);
  };
  const rest = () => moveTo(current());
  const place = () => {
    if (!wide.matches) return;
    links.classList.remove("ind-anim");
    links.classList.toggle("ind-hidden", !current());
    if (current()) setBox(current());
    links.classList.add("has-ind");
    void pill.offsetWidth;
    links.classList.add("ind-anim");
  };
  items.forEach((a) => {
    a.addEventListener("pointerenter", () => moveTo(a));
    a.addEventListener("focus", () => moveTo(a));
  });
  links.addEventListener("pointerleave", rest);
  links.addEventListener("focusout", rest);
  window.addEventListener("resize", place);
  wide.addEventListener("change", place);
  document.fonts?.ready.then(place);
  place();
}

// With a mouse, the hero artwork shifts slightly with the pointer; site.css gives each part its own depth.
function initHeroParallax() {
  const hero = document.querySelector(".hero");
  const scene = hero?.querySelector(".scene");
  if (!scene || reduceMotion || !finePointer) return;
  let frame = 0;
  let x = 0;
  let y = 0;
  const apply = () => {
    frame = 0;
    scene.style.setProperty("--mx", x.toFixed(3));
    scene.style.setProperty("--my", y.toFixed(3));
  };
  hero.addEventListener(
    "pointermove",
    (event) => {
      const r = scene.getBoundingClientRect();
      x = clamp((event.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2), -1, 1);
      y = clamp((event.clientY - (r.top + r.height / 2)) / (window.innerHeight / 2), -1, 1);
      if (!frame) frame = requestAnimationFrame(apply);
    },
    { passive: true }
  );
  hero.addEventListener("pointerleave", () => {
    x = 0;
    y = 0;
    if (!frame) frame = requestAnimationFrame(apply);
  });
}

// With a mouse, a project card leans toward the pointer. Cards are drawn later, so this listens on the page.
const TILT_MAX = 5; // degrees
function initCardTilt() {
  if (reduceMotion || !finePointer) return;
  let card = null;
  let last = null;
  let frame = 0;
  const release = () => {
    if (!card) return;
    card.classList.remove("tilt");
    card.style.removeProperty("--rx");
    card.style.removeProperty("--ry");
    card = null;
  };
  const lean = () => {
    frame = 0;
    if (!card || !last) return;
    const r = card.getBoundingClientRect();
    const px = clamp((last.clientX - r.left) / r.width, 0, 1) - 0.5;
    const py = clamp((last.clientY - r.top) / r.height, 0, 1) - 0.5;
    card.style.setProperty("--ry", `${(px * 2 * TILT_MAX).toFixed(2)}deg`);
    card.style.setProperty("--rx", `${(-py * 2 * TILT_MAX).toFixed(2)}deg`);
    card.classList.add("tilt");
  };
  document.addEventListener(
    "pointermove",
    (event) => {
      const hit = event.pointerType === "mouse" && event.target instanceof Element ? event.target.closest(".project-card") : null;
      if (hit !== card) release();
      if (!hit) return;
      card = hit;
      last = event;
      if (!frame) frame = requestAnimationFrame(lean);
    },
    { passive: true }
  );
  document.documentElement.addEventListener("pointerleave", release);
}

function initFooterYear() {
  const year = String(new Date().getFullYear());
  document.querySelectorAll("[data-year]").forEach((el) => {
    el.textContent = year;
  });
}

document.addEventListener("DOMContentLoaded", () => {
  initFooterYear();
  if (document.body.hasAttribute("data-standalone")) initStandaloneNav();
  initMenuState();
  initCountUps();
  initTagMarquees();
  initSkillStrip();
  initScrollMotion();
  initNavIndicator();
  initHeroParallax();
  initCardTilt();
});
