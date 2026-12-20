// Pre-renders the public pages so search engines, link previews and AI assistants see the real content
// without running any script.
//
// It opens each page in headless Chrome against the live Supabase content, then writes what the page
// scripts drew back into the HTML files. It also gives every published project its own page at
// /projects/<slug>, refreshes the content snapshot the pages start from, the sitemap, and the redirects
// from the old /project?id= addresses.
//
//   npm run prerender
//
// Visitors still get live content: the page scripts load the latest data and redraw, as before.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { launchChrome, sleep } from "./lib/chrome.mjs";
import { serve } from "./lib/serve.mjs";
import { setInner, getInner, editStartTag, setAttr, escapeAttr, escapeText } from "./lib/html.mjs";
import { buildSitemap, readRuntimeConfig, readSlugs } from "./build-sitemap.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE_DIR = join(ROOT, "portfolio");
// Stored apart from projects.html so the two never clash on the server; the address is still /projects/<slug>.
const PROJECTS_DIR = join(SITE_DIR, "project-pages");
const SLUGS_FILE = join(ROOT, "tools", "project-slugs.json");
const SNAPSHOT_FILE = join(SITE_DIR, "assets", "js", "content-snapshot.js");
const { site, supabaseUrl, anonKey } = readRuntimeConfig();

// Text the page scripts set from the profile and page text, on whichever page has the element.
const TEXT_IDS = [
  "hero-prefix", "hero-name", "hero-tagline", "hero-location", "profile-name", "profile-location", "profile-email",
  "stat-years", "stat-clients", "stat-speed", "stat-traffic", "about-summary", "about-summary-2", "profile-bio-container",
  "availability-badge", "contact-recipient-label", "pt-about-title", "pt-projects-title", "pt-projects-sub",
  "pt-feedback-title", "pt-feedback-sub", "pt-cta-title", "pt-cta-body",
];
// The sections each page's scripts draw. Only these and TEXT_IDS are baked; the rest of each file is hand-written.
const PAGES = [
  { file: "index.html", path: "/", ready: "#home-projects-grid .project-card",
    ids: ["home-projects-grid", "home-experience-path", "home-skill-cards", "home-tech-stack-grid", "home-testimonials-grid"] },
  { file: "about.html", path: "/about", ready: "#education-grid > *", ids: ["education-grid", "certifications-grid"] },
  { file: "skills.html", path: "/skills", ready: "#skill-technical-grid > *", ids: ["skill-technical-grid", "skills-tech-stack-grid", "skill-soft-grid"] },
  { file: "experience.html", path: "/experience", ready: "#experience-timeline > *", ids: ["experience-timeline"] },
  { file: "projects.html", path: "/projects", ready: "#projects-container .project-card", ids: ["project-filter-list", "projects-container"] },
];
// Pages that load the page scripts, so they need the snapshot script before them.
const SCRIPT_PAGES = ["index.html", "about.html", "skills.html", "experience.html", "projects.html", "project.html", "contact.html"];

// ---------- file helpers: edits work on LF text and keep each file's own line endings ----------
function readText(file) {
  const raw = readFileSync(file, "utf8");
  return { text: raw.replace(/\r\n/g, "\n"), crlf: raw.includes("\r\n") };
}
function writeText(file, text, crlf) {
  const out = crlf ? text.replace(/\n/g, "\r\n") : text;
  if (existsSync(file) && readFileSync(file, "utf8") === out) return false;
  writeFileSync(file, out);
  return true;
}
const changed = new Set();
function save(file, text, crlf) {
  if (writeText(file, text, crlf)) changed.add(file.slice(ROOT.length + 1).replace(/\\/g, "/"));
}

// ---------- slugs: stable addresses for project pages ----------
function slugify(title) {
  return String(title).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "") || "project";
}
// Once a project has an address it keeps it, even if its title changes, so links never break.
function assignSlugs(projects) {
  const slugs = readSlugs();
  const taken = new Set(Object.values(slugs));
  for (const p of projects) {
    if (slugs[p.id]) continue;
    const base = slugify(p.title);
    let slug = base;
    for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
    slugs[p.id] = slug;
    taken.add(slug);
  }
  const sorted = Object.fromEntries(Object.entries(slugs).sort(([a], [b]) => a.localeCompare(b)));
  if (writeText(SLUGS_FILE, JSON.stringify(sorted, null, 2) + "\n", false)) changed.add("tools/project-slugs.json");
  return sorted;
}

// ---------- in-page helpers ----------
const SETUP = `
  window.EA_PRERENDER = true;
  document.addEventListener("ea:content", (e) => { if (e.detail && e.detail.live) window.__eaLive = true; });
`;
// Copies the drawn sections without the motion extras the scripts add on top (they are added again in the browser).
const extract = (ids) => `(() => {
  const out = {};
  for (const id of ${JSON.stringify(ids)}) {
    const el = document.getElementById(id);
    if (!el) continue;
    const c = el.cloneNode(true);
    c.querySelectorAll(".is-clone, .sgroup[aria-hidden], .tag-group[aria-hidden], script").forEach((n) => n.remove());
    c.querySelectorAll("[data-marquee]").forEach((row) => {
      const group = row.querySelector(".tag-marquee .tag-group");
      if (group) row.append(...group.childNodes);
      row.querySelector(".tag-marquee")?.remove();
      row.removeAttribute("data-marquee");
      row.classList.remove("is-scrolling");
    });
    c.querySelectorAll(".reveal.active").forEach((n) => n.classList.remove("active"));
    c.querySelectorAll("[style]").forEach((n) => { if (!n.getAttribute("style").trim()) n.removeAttribute("style"); });
    c.querySelectorAll('[class=""]').forEach((n) => n.removeAttribute("class"));
    out[id] = c.innerHTML;
  }
  return out;
})()`;

// The Client Feedback section stays hidden while no testimonial is published, so the baked home page
// matches what the page scripts show (they unhide it as soon as one is published).
function setFeedbackVisibility(text, show) {
  const re = /<section class="sec s-quotes"([^>]*?)( hidden)?>/;
  if (!re.test(text)) throw new Error("index.html: the Client Feedback section was not found.");
  return text.replace(re, (m, attrs) => `<section class="sec s-quotes"${attrs}${show ? "" : " hidden"}>`);
}

// Every published project has its own page by now, so an old-style link can only point at a draft.
function assertNoDraftLinks(parts, where) {
  for (const [id, html] of Object.entries(parts)) {
    if (/\/project\?id=/.test(html)) throw new Error(`${where}: #${id} links to a project that is not published.`);
  }
}

async function render(page, url, ready) {
  await page.goto(url);
  await page.waitFor("window.__eaLive === true", 45000);
  if (ready) await page.waitFor(`document.querySelector(${JSON.stringify(ready)})`, 20000);
  await sleep(900); // the last redraws after the live content arrives
}

// ---------- the snapshot the page scripts start from ----------
async function loadContent(page, origin) {
  await page.goto(`${origin}/`);
  const data = await page.eval(`(async () => {
    const m = await import("/assets/js/content-service.js?v=20260407");
    const [content, projects, testimonials] = await Promise.all([m.loadSiteContent(), m.loadProjects(), m.loadTestimonials()]);
    return JSON.stringify({ content, projects, testimonials });
  })()`);
  const { content, projects, testimonials } = JSON.parse(data);

  // Check it really is the live content, not the built-in defaults the site falls back to offline.
  const headers = { apikey: anonKey, Authorization: `Bearer ${anonKey}` };
  const response = await fetch(`${supabaseUrl}/rest/v1/projects?select=id,payload`, { headers });
  if (!response.ok) throw new Error(`Could not read the live projects (${response.status}); stopping.`);
  const live = await response.json();
  const livePublished = live.filter((r) => r.payload?.title && r.payload?.published !== false).map((r) => r.payload.id || r.id).sort();
  const published = projects.filter((p) => p && p.title && p.published !== false);
  if (JSON.stringify(published.map((p) => p.id).sort()) !== JSON.stringify(livePublished)) {
    throw new Error("The content the page loaded does not match the live projects; stopping so nothing stale is written.");
  }
  if (!content?.profile?.name) throw new Error("The live profile is missing; stopping.");
  return { content, projects: published, testimonials: (testimonials || []).filter((t) => t && t.published !== false) };
}

function writeSnapshot({ content, projects, testimonials }, slugs) {
  const s = content.settings || {};
  const snapshot = {
    // Only the settings the public pages use; the rest stays in the database.
    content: { ...content, settings: {
      siteUrl: s.siteUrl || "",
      adminContactLabel: s.adminContactLabel || "",
      analyticsMeasurementId: s.analyticsMeasurementId || "",
      searchConsole: { verificationTags: s.searchConsole?.verificationTags || "" },
    } },
    projects,
    testimonials,
    paths: Object.fromEntries(projects.map((p) => [p.id, slugs[p.id]])),
  };
  const json = JSON.stringify(snapshot);
  const hash = createHash("sha1").update(json).digest("hex").slice(0, 10);
  const body = `// Generated by tools/prerender.mjs from the published content. Do not edit: run npm run prerender.\nwindow.EA_CONTENT_SNAPSHOT=${json};\n`;
  if (writeText(SNAPSHOT_FILE, body, false)) changed.add("portfolio/assets/js/content-snapshot.js");
  return hash;
}

// Every page that runs the page scripts loads the snapshot first, with a version that changes with the content.
function linkSnapshot(text, hash, root = "") {
  const tag = `<script src="${root}assets/js/content-snapshot.js?v=${hash}"></script>`;
  if (/<script src="\/?assets\/js\/content-snapshot\.js[^"]*"><\/script>/.test(text)) {
    return text.replace(/<script src="\/?assets\/js\/content-snapshot\.js[^"]*"><\/script>/, tag);
  }
  const config = text.match(/\n([ \t]*)<script src="\/?assets\/js\/runtime-config\.js[^"]*"><\/script>\n/);
  if (!config) throw new Error("No runtime-config.js script tag to put the snapshot after.");
  return text.replace(config[0], `${config[0]}${config[1]}${tag}\n`);
}

// ---------- project pages ----------
const absolute = (url) => {
  if (!url) return "";
  try { return new URL(url, `${site}/`).toString(); } catch { return ""; }
};
// Search results show about 160 characters of a description; longer ones are cut at a word.
const clip = (text, max = 160) => {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 3);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 80 ? cut.lastIndexOf(" ") : cut.length).replace(/[\s,;:.]+$/, "")}...`;
};
const setMeta = (text, attr, key, value) => {
  const re = new RegExp(`<meta ${attr}="${key}" content="[^"]*">`);
  if (!re.test(text)) throw new Error(`The project template has no ${key} tag.`);
  return text.replace(re, `<meta ${attr}="${key}" content="${escapeAttr(value)}">`);
};

function projectPage(template, project, slug, parts) {
  const url = `${site}/projects/${slug}`;
  const kind = project.category ? `${String(project.category).replace(/^wordpress$/i, "WordPress")} ` : "";
  const title = `${project.title} | ${kind}Project by Ebenezer Ajala`;
  const summary = String(project.shortDesc || "").replace(/\s+/g, " ").trim();
  const description = clip(summary
    || `${project.title}, a ${kind.toLowerCase()}project by Ebenezer Ajala, website and software developer in Lagos, Nigeria.`);
  const image = absolute(project.featuredImage || project.image);

  let text = template.replace(/<title>[^<]*<\/title>/, `<title>${escapeText(title)}</title>`);
  text = setMeta(text, "name", "description", description);
  for (const [attr, key] of [["property", "og:title"], ["name", "twitter:title"]]) text = setMeta(text, attr, key, title);
  for (const [attr, key] of [["property", "og:description"], ["name", "twitter:description"]]) text = setMeta(text, attr, key, description);
  if (image) {
    text = setMeta(text, "property", "og:image", image);
    text = setMeta(text, "name", "twitter:image", image);
    text = text.replace(/[ \t]*<meta property="og:image:(?:width|height)" content="[^"]*">\n/g, "");
    text = setMeta(text, "property", "og:image:alt", `${project.title}, a project by Ebenezer Ajala`);
  }
  text = text.replace(/(\n([ \t]*)<meta property="og:description"[^>]*>)/, `$1\n$2<meta property="og:url" content="${url}">`);
  text = text.replace(/(\n([ \t]*)<meta name="twitter:image"[^>]*>)/, `$1\n$2<link rel="canonical" href="${url}">`);

  // Structured data: the site and person from the template, plus this page, the project and its breadcrumb.
  const ld = text.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  const graph = JSON.parse(ld[1])["@graph"].filter((n) => n["@type"] === "WebSite" || n["@type"] === "Person");
  const work = {
    "@type": "CreativeWork", "@id": `${url}#project`, name: project.title, headline: project.title,
    url: project.url || url, mainEntityOfPage: { "@id": `${url}#webpage` }, creator: { "@id": `${site}/#person` },
  };
  if (summary) work.description = summary;
  if (image) work.image = image;
  if (project.category) work.genre = project.category;
  if (project.tags?.length) work.keywords = project.tags.join(", ");
  graph.push(
    { "@type": "ItemPage", "@id": `${url}#webpage`, url, name: title, description, inLanguage: "en",
      isPartOf: { "@id": `${site}/#website` }, mainEntity: { "@id": `${url}#project` }, breadcrumb: { "@id": `${url}#breadcrumb` } },
    work,
    { "@type": "BreadcrumbList", "@id": `${url}#breadcrumb`, itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${site}/` },
      { "@type": "ListItem", position: 2, name: "Projects", item: `${site}/projects` },
      { "@type": "ListItem", position: 3, name: project.title, item: url },
    ] },
  );
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
  text = text.replace(ld[0], () => `<script type="application/ld+json">${json}</script>`);

  // The case study itself, and the strip of other projects, shown without waiting for the script.
  text = setInner(text, "project-detail", parts["project-detail"]);
  text = editStartTag(text, "project-detail", (tag) => setAttr(tag, "data-project-id", project.id));
  text = setInner(text, "project-nav-strip", parts["project-nav-strip"] || "");
  for (const id of ["project-nav-section", "project-cta"]) text = editStartTag(text, id, (tag) => setAttr(tag, "hidden", null));

  // These pages sit one folder down, so every site-relative link and file gets a leading slash.
  return text.replace(/(\s(?:href|src)=")(?![a-z][a-z0-9+.-]*:|\/|#)/gi, "$1/");
}

// The projects page lists every published project in its structured data, at the new addresses.
function addProjectList(text, projects, slugs) {
  const ld = text.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  if (!ld) throw new Error("projects.html has no structured data block.");
  const data = JSON.parse(ld[1]);
  const listId = `${site}/projects#list`;
  data["@graph"] = data["@graph"].filter((n) => n["@id"] !== listId);
  const pageNode = data["@graph"].find((n) => n["@type"] === "CollectionPage");
  if (pageNode) pageNode.mainEntity = { "@id": listId };
  data["@graph"].push({
    "@type": "ItemList", "@id": listId, name: "Projects by Ebenezer Ajala", numberOfItems: projects.length,
    itemListElement: projects.map((p, i) => ({ "@type": "ListItem", position: i + 1, name: p.title, url: `${site}/projects/${slugs[p.id]}` })),
  });
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return text.replace(ld[0], () => `<script type="application/ld+json">${json}</script>`);
}

// A project that is no longer published keeps a small page at its address that sends people to the list.
const retiredPage = (slug) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="robots" content="noindex,follow">
  <meta http-equiv="refresh" content="0; url=/projects">
  <title>Projects | Ebenezer Ajala</title>
  <link rel="canonical" href="${site}/projects">
</head>
<body>
  <p><a href="/projects">See all projects by Ebenezer Ajala</a></p>
</body>
</html>
`;

// ---------- redirects from the old /project?id= addresses ----------
function writeRedirects(projects, slugs) {
  const safe = projects.filter((p) => /^[\w-]+$/.test(p.id) && slugs[p.id]);

  const htaccess = join(SITE_DIR, ".htaccess");
  const { text, crlf } = readText(htaccess);
  const begin = "  # BEGIN project redirects (written by tools/prerender.mjs)";
  const end = "  # END project redirects";
  const block = [
    begin,
    ...safe.flatMap((p) => [
      `  RewriteCond %{QUERY_STRING} (?:^|&)id=${p.id}(?:&|$)`,
      `  RewriteRule ^project(?:\\.html)?$ /projects/${slugs[p.id]} [R=301,L,QSD]`,
    ]),
    end,
  ].join("\n");
  let next;
  if (text.includes(begin)) {
    next = text.replace(new RegExp(`${begin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s\\S]*?${end}`), () => block);
  } else {
    const anchor = "  RewriteRule ^ https://%1%{REQUEST_URI} [L,R=301]\n";
    if (!text.includes(anchor)) throw new Error("Could not find where to put the project redirects in .htaccess.");
    next = text.replace(anchor, () => `${anchor}\n${block}\n`);
  }
  save(htaccess, next, crlf);

  const vercelFile = join(ROOT, "vercel.json");
  const vercel = JSON.parse(readFileSync(vercelFile, "utf8"));
  vercel.redirects = safe.map((p) => ({
    source: "/project",
    has: [{ type: "query", key: "id", value: `^${p.id}$` }],
    destination: `/projects/${slugs[p.id]}`,
    permanent: true,
  }));
  const raw = readFileSync(vercelFile, "utf8");
  save(vercelFile, JSON.stringify(vercel, null, 2) + "\n", raw.includes("\r\n"));
}

// ---------- run ----------
const server = await serve(SITE_DIR);
const chrome = await launchChrome();
try {
  const page = await chrome.newPage();
  await page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  // Reduced motion makes the scripts skip their copied cards, moving strips and counters, so only real content is baked.
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await page.send("Emulation.setTimezoneOverride", { timezoneId: "Africa/Lagos" });
  await page.send("Emulation.setLocaleOverride", { locale: "en-US" });
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: SETUP });

  console.log("Loading the live content...");
  const data = await loadContent(page, server.origin);
  const slugs = assignSlugs(data.projects);
  const hash = writeSnapshot(data, slugs);
  for (const file of SCRIPT_PAGES) {
    const path = join(SITE_DIR, file);
    const { text, crlf } = readText(path);
    save(path, linkSnapshot(text, hash), crlf);
  }

  for (const p of PAGES) {
    process.stdout.write(`Rendering ${p.path} ... `);
    await render(page, server.origin + p.path, p.ready);
    const ids = [...p.ids, ...TEXT_IDS];
    const parts = await page.eval(extract(ids));
    assertNoDraftLinks(parts, p.path);
    const path = join(SITE_DIR, p.file);
    let { text, crlf } = readText(path);
    for (const id of ids) if (id in parts && getInner(text, id) !== null) text = setInner(text, id, parts[id]);
    if (p.file === "projects.html") text = addProjectList(text, data.projects, slugs);
    if (p.file === "index.html") text = setFeedbackVisibility(text, data.testimonials.length > 0);
    save(path, text, crlf);
    console.log("done");
  }

  mkdirSync(PROJECTS_DIR, { recursive: true });
  const template = readText(join(SITE_DIR, "project.html")).text;
  const live = new Set();
  for (const project of data.projects) {
    const slug = slugs[project.id];
    process.stdout.write(`Rendering /projects/${slug} ... `);
    await render(page, `${server.origin}/project?id=${encodeURIComponent(project.id)}`, "#project-detail .pd-topbar");
    const parts = await page.eval(extract(["project-detail", "project-nav-strip"]));
    assertNoDraftLinks(parts, `/projects/${slug}`);
    if (!parts["project-detail"]?.trim()) throw new Error(`The page for ${project.title} came out empty.`);
    save(join(PROJECTS_DIR, `${slug}.html`), projectPage(template, project, slug, parts), false);
    live.add(`${slug}.html`);
    console.log("done");
  }
  for (const file of readdirSync(PROJECTS_DIR)) {
    if (file.endsWith(".html") && !live.has(file)) save(join(PROJECTS_DIR, file), retiredPage(file.slice(0, -5)), false);
  }

  writeRedirects(data.projects, slugs);
  page.close();
} finally {
  chrome.close();
  await server.close();
}

const sitemap = await buildSitemap();
console.log(`\nSitemap: ${sitemap.pages} pages and ${sitemap.projects.length} projects.`);
console.log(changed.size ? `Changed:\n  ${[...changed].join("\n  ")}` : "Nothing changed.");
