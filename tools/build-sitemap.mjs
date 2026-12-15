// Rebuilds portfolio/sitemap.xml: the fixed pages plus one entry per published project.
// The full build (npm run prerender) runs this itself; on its own it is:  npm run sitemap
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE_DIR = join(ROOT, "portfolio");
const SLUGS_FILE = join(ROOT, "tools", "project-slugs.json");
const PAGES = [
  ["/", "index.html"],
  ["/about", "about.html"],
  ["/skills", "skills.html"],
  ["/experience", "experience.html"],
  ["/projects", "projects.html"],
  ["/contact", "contact.html"],
];

// The public site settings the pages themselves use (address and read-only key).
export function readRuntimeConfig() {
  const config = readFileSync(join(SITE_DIR, "assets/js/runtime-config.js"), "utf8");
  const pick = (name) => config.match(new RegExp(`"${name}":\\s*"([^"]+)"`))?.[1] || "";
  const site = pick("siteUrl").replace(/\/+$/, "");
  const supabaseUrl = pick("url");
  const anonKey = pick("anonKey");
  if (!site || !supabaseUrl || !anonKey) throw new Error("runtime-config.js is missing the site address or the Supabase settings.");
  return { site, supabaseUrl, anonKey };
}

export function readSlugs() {
  return existsSync(SLUGS_FILE) ? JSON.parse(readFileSync(SLUGS_FILE, "utf8")) : {};
}

const today = () => new Date().toISOString().slice(0, 10);

// A file's date is its last commit, or today when it has changes that are not committed yet.
function fileDate(path) {
  try {
    const dirty = execFileSync("git", ["status", "--porcelain", "--", path], { cwd: ROOT, encoding: "utf8" }).trim();
    if (dirty) return today();
    return execFileSync("git", ["log", "-1", "--format=%cs", "--", path], { cwd: ROOT, encoding: "utf8" }).trim() || today();
  } catch {
    return today();
  }
}

const xml = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function buildSitemap() {
  const { site, supabaseUrl, anonKey } = readRuntimeConfig();
  const slugs = readSlugs();
  const response = await fetch(`${supabaseUrl}/rest/v1/projects?select=id,payload,updated_at`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
  });
  if (!response.ok) throw new Error(`Could not read the projects (${response.status}).`);
  const projects = (await response.json())
    .filter((row) => row.payload?.title && row.payload?.published !== false)
    .sort((a, b) => (a.payload.displayOrder ?? 999) - (b.payload.displayOrder ?? 999) || String(a.id).localeCompare(String(b.id)));

  const entries = [
    ...PAGES.map(([path, file]) => ({ loc: site + path, lastmod: fileDate(`portfolio/${file}`) })),
    ...projects.map((row) => {
      const id = row.payload.id || row.id;
      const slug = slugs[id];
      // A project with its own page is listed at that address; otherwise at the shared project page.
      return slug
        ? { loc: `${site}/projects/${slug}`, lastmod: fileDate(`portfolio/project-pages/${slug}.html`) }
        : { loc: `${site}/project?id=${encodeURIComponent(id)}`, lastmod: String(row.updated_at || today()).slice(0, 10) };
    }),
  ];

  const body = entries
    .map((entry) => `  <url>\n    <loc>${xml(entry.loc)}</loc>\n    <lastmod>${entry.lastmod}</lastmod>\n  </url>`)
    .join("\n");
  writeFileSync(
    join(SITE_DIR, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`,
  );
  return { pages: PAGES.length, projects: projects.map((row) => row.payload.title) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await buildSitemap();
  console.log(`sitemap.xml: ${result.pages} pages and ${result.projects.length} projects`);
  for (const title of result.projects) console.log(`  ${title}`);
}
