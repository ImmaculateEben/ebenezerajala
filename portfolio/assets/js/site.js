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

function renderHeroChips(technical) {
  const list = document.getElementById("home-hero-chips");
  if (!list || !technical.length) return;
  list.innerHTML = technical
    .slice(0, 6)
    .map(
      (cat, i) =>
        `<li><span class="pi tone-${tone(i)}"><i class="${esc(cat.icon || "fa-solid fa-code")}" aria-hidden="true"></i></span>${esc(cat.category)}</li>`
    )
    .join("");
}

function renderSkillCards(technical) {
  const grid = document.getElementById("home-skill-cards");
  if (!grid) return;
  grid.innerHTML = technical
    .map((cat, i) => {
      const items = (cat.items || []).map((item) => `<li>${esc(item)}</li>`).join("");
      return `<article class="scard tone-${tone(i)} reveal delay-${(i % 4) + 1}">
        <div class="spot" aria-hidden="true"><i class="${esc(cat.icon || "fa-solid fa-code")}"></i></div>
        <h3>${esc(cat.category)}</h3>
        <ul class="mini-pills">${items}</ul>
      </article>`;
    })
    .join("");
  grid.dataset.count = String(technical.length);
}

function renderExperiencePath(experience) {
  const path = document.getElementById("home-experience-path");
  if (!path) return;
  const items = experience.slice(0, 4);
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

document.addEventListener("ea:content", (event) => {
  const { content, live } = event.detail || {};
  const profile = content?.profile || {};
  const technical = content?.skills?.technical || [];

  renderOnce("chips", technical, renderHeroChips);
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

document.addEventListener("DOMContentLoaded", () => {
  if (document.body.hasAttribute("data-standalone")) initStandaloneNav();
  initMenuState();
  initCountUps();
  initTagMarquees();
});
