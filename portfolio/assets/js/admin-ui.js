// Dashboard conveniences that sit on top of admin.js: table search, unsaved-change tracking,
// a discard check before a form is cleared, and Ctrl/Cmd + S to save.
(function () {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

  /* ---------- Table search and filters ---------- */
  const PROJECT_FILTERS = {
    published: (row) => !!row.querySelector(".proj-vis.active"),
    draft: (row) => !!row.querySelector(".proj-vis") && !row.querySelector(".proj-vis.active"),
    featured: (row) => !!row.querySelector(".proj-star.active"),
  };

  function setupTableFilter(tbodyId) {
    const tbody = document.getElementById(tbodyId);
    if (!tbody) return;
    const controls = $$(`[data-filter-table="${tbodyId}"]`);
    const observer = new MutationObserver(apply);

    function apply() {
      observer.disconnect();
      const query = (controls.find((c) => c.type === "search")?.value || "").trim().toLowerCase();
      const mode = controls.find((c) => c.tagName === "SELECT")?.value || "";
      $$("tr.table-empty", tbody).forEach((row) => row.remove());

      const rows = $$("tr", tbody).filter((row) => !row.querySelector("td[colspan]"));
      let shown = 0;
      rows.forEach((row) => {
        const textMatch = !query || row.textContent.toLowerCase().includes(query);
        const modeMatch = !mode || !PROJECT_FILTERS[mode] || PROJECT_FILTERS[mode](row);
        row.hidden = !(textMatch && modeMatch);
        if (!row.hidden) shown += 1;
      });

      if (rows.length && !shown) {
        const cols = tbody.closest("table")?.querySelectorAll("thead th").length || 1;
        const empty = document.createElement("tr");
        empty.className = "table-empty";
        empty.innerHTML = `<td colspan="${cols}">Nothing matches this search.</td>`;
        tbody.appendChild(empty);
      }
      observer.observe(tbody, { childList: true });
    }

    controls.forEach((c) => c.addEventListener(c.tagName === "SELECT" ? "change" : "input", apply));
    observer.observe(tbody, { childList: true });
  }

  /* ---------- Unsaved changes ---------- */
  // Forms that hold content. Login, password, invite, version tools and the AI prompt are left out.
  const TRACKED = ["hero-form", "profile-form", "proj-form", "skills-form", "tech-skill-form", "soft-skill-form",
    "exp-form", "edu-form", "cert-form", "test-form", "pages-form", "settings-form", "search-console-form"];
  const dirty = new Set();

  function actionsFor(form) {
    let actions = $(".form-actions", form);
    if (!actions) {
      const submit = $('[type="submit"]', form);
      actions = submit ? submit.parentElement : form;
    }
    return actions;
  }

  function setDirty(form, value) {
    if (!form) return;
    const actions = actionsFor(form);
    let pill = $(".dirty-pill", actions);
    let hint = $(".save-hint", actions);
    if (value) {
      dirty.add(form.id);
      if (!pill) {
        pill = document.createElement("span");
        pill.className = "dirty-pill";
        pill.textContent = "Unsaved changes";
        hint = document.createElement("span");
        hint.className = "save-hint";
        hint.innerHTML = `<kbd>${isMac ? "Cmd" : "Ctrl"}</kbd> + <kbd>S</kbd> to save`;
        actions.append(pill, hint);
      }
    } else {
      dirty.delete(form.id);
      pill?.remove();
      hint?.remove();
    }
  }

  function statusFor(form) {
    let next = form.nextElementSibling;
    while (next && !next.classList.contains("admin-status")) next = next.nextElementSibling;
    return next;
  }

  function setupDirtyTracking(form) {
    const markDirty = (event) => {
      if (event.target.type === "search" || event.target.type === "hidden") return;
      setDirty(form, true);
    };
    form.addEventListener("input", markDirty);
    form.addEventListener("change", markDirty);
    // Tech stack chips are toggled by clicks rather than inputs.
    if (form.id === "skills-form") {
      form.addEventListener("click", (event) => {
        if (event.target.closest(".tech-chip")) setDirty(form, true);
      });
    }

    // A save clears the marker once admin.js reports success; an error keeps it.
    const status = statusFor(form);
    form.addEventListener("submit", () => {
      if (!status) return setDirty(form, false);
      form.dataset.saving = "1";
    });
    if (status) {
      new MutationObserver(() => {
        if (form.dataset.saving !== "1" || status.hidden) return;
        delete form.dataset.saving;
        if (status.classList.contains("is-success")) setDirty(form, false);
      }).observe(status, { attributes: true, attributeFilter: ["hidden", "class"], childList: true });
    }
  }

  function confirmDiscard() {
    return window.confirm("You have unsaved changes. Discard them?");
  }

  // Edit, New, Add and Log Out all replace what is in the form, so ask first when it has edits.
  document.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;

    if (button.id === "admin-logout-btn") {
      if (dirty.size && !confirmDiscard()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      [...dirty].forEach((id) => setDirty(document.getElementById(id), false));
      return;
    }

    const name = [button.id, ...button.classList].find((n) => /-(edit|reset|add)$/.test(n));
    if (!name) return;
    const form = document.getElementById(name.replace(/-(edit|reset|add)$/, "-form"));
    if (!form || !dirty.has(form.id)) return;
    if (!confirmDiscard()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    setDirty(form, false);
  }, true);

  // On narrow screens the message opens below the list, so bring it into view.
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".msg-view") || !window.matchMedia("(max-width: 1180px)").matches) return;
    setTimeout(() => document.getElementById("msg-detail")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
  });

  window.addEventListener("beforeunload", (event) => {
    if (!dirty.size) return;
    event.preventDefault();
    event.returnValue = "";
  });

  /* ---------- Ctrl/Cmd + S ---------- */
  document.addEventListener("keydown", (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return;
    const shell = document.getElementById("admin-shell");
    if (!shell || shell.hidden) return;
    event.preventDefault();

    // Save the form being edited, or else the one with unsaved changes in the open section.
    // Untouched forms are left alone, since every save adds a restore point to the history.
    const section = $(".admin-section:not([hidden])");
    const focused = document.activeElement?.closest("form");
    const form = focused
      ? (TRACKED.includes(focused.id) ? focused : null)
      : section && $$("form", section).find((f) => dirty.has(f.id));
    if (form && typeof form.requestSubmit === "function") form.requestSubmit();
  });

  /* ---------- Experience form: dates and dropdowns ---------- */
  // The site shows one line such as "Oct 2025 - Present"; the form builds it from month and year pickers.
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const CUSTOM = "__custom";

  // Selects a saved value, adding it to the list first when it is not one of the options.
  function selectValue(select, value) {
    if (!select) return;
    value = String(value ?? "").trim();
    if (value && ![...select.options].some((o) => o.value === value)) {
      const custom = [...select.options].find((o) => o.value === CUSTOM);
      select.insertBefore(new Option(value, value), custom || null);
    }
    select.value = value;
  }

  // Reads "Oct 2025 - Present", "Apr 2025 - Mar 2026", "2019 - 2024" or "2024". Returns null for anything else.
  function parsePeriod(text) {
    const m = String(text || "").trim().match(
      /^(?:([a-z]{3})[a-z]*\.?\s+)?(\d{4})(?:\s*(?:-|\u2013|\u2014|to)\s*(?:(present|current|now)|(?:([a-z]{3})[a-z]*\.?\s+)?(\d{4})))?$/i);
    if (!m) return null;
    const month = (word) => {
      if (!word) return "";
      const found = MONTHS.find((name) => name.toLowerCase() === word.toLowerCase());
      return found || null;
    };
    const startMonth = month(m[1]);
    const endMonth = month(m[4]);
    if (startMonth === null || endMonth === null) return null;
    return { startMonth, startYear: m[2], current: Boolean(m[3]), endMonth, endYear: m[5] || "" };
  }

  function setupExperienceForm() {
    const form = document.getElementById("exp-form");
    const el = (id) => document.getElementById(id);
    if (!form || !el("exp-start-year")) return;
    const date = el("exp-date");
    const note = el("exp-date-note");
    const current = el("exp-current");
    const startMonth = el("exp-start-month");
    const startYear = el("exp-start-year");
    const endMonth = el("exp-end-month");
    const endYear = el("exp-end-year");
    const badge = el("exp-badge");
    const colour = el("exp-badge-cls");
    const preview = el("exp-badge-preview");
    const pairs = [[el("exp-type"), el("exp-type-custom")], [badge, el("exp-badge-custom")]];
    const dateFields = [startMonth, startYear, endMonth, endYear, current];

    const thisYear = new Date().getFullYear();
    [startMonth, endMonth].forEach((select) => MONTHS.forEach((m) => select.add(new Option(m, m))));
    [startYear, endYear].forEach((select) => {
      for (let y = thisYear + 1; y >= 1980; y--) select.add(new Option(String(y), String(y)));
    });

    const monthIndex = (select, fallback) => (select.value ? MONTHS.indexOf(select.value) : fallback);

    function sync() {
      endMonth.disabled = endYear.disabled = current.checked;
      pairs.forEach(([select, input]) => { input.hidden = select.value !== CUSTOM; });

      const label = badge.value === CUSTOM ? el("exp-badge-custom").value.trim() : badge.value;
      colour.disabled = !label;
      preview.hidden = !label;
      preview.textContent = label;
      preview.className = `badge-preview ${colour.value}`;

      // Missing months count as January for the start and December for the end.
      const start = startYear.value ? Number(startYear.value) * 12 + monthIndex(startMonth, 0) : null;
      const end = !current.checked && endYear.value ? Number(endYear.value) * 12 + monthIndex(endMonth, 11) : null;
      const hasEnd = current.checked || endYear.value;
      startYear.setCustomValidity(hasEnd && !startYear.value ? "Pick a start year." : "");
      endYear.setCustomValidity(start !== null && end !== null && end < start ? "The end date is before the start date." : "");
    }

    function compose() {
      if (date.dataset.raw !== undefined) return date.dataset.raw;
      if (!startYear.value) return "";
      const start = [startMonth.value, startYear.value].filter(Boolean).join(" ");
      const end = current.checked ? "Present" : endYear.value ? [endMonth.value, endYear.value].filter(Boolean).join(" ") : "";
      return end ? `${start} - ${end}` : start;
    }

    function keepRaw(text) {
      if (text) date.dataset.raw = text;
      else delete date.dataset.raw;
      note.hidden = !text;
      note.textContent = text ? `Saved as "${text}". Pick dates above to replace it.` : "";
    }

    form.addEventListener("change", (event) => {
      if (dateFields.includes(event.target)) keepRaw("");
      const pair = pairs.find(([select]) => select === event.target);
      if (pair && pair[0].value === CUSTOM) setTimeout(() => pair[1].focus());
      sync();
    });
    form.addEventListener("input", sync);

    // admin.js fires this after filling the form with an entry to edit.
    form.addEventListener("entry:load", (event) => {
      const entry = event.detail || {};
      const period = parsePeriod(entry.date);
      selectValue(startMonth, period?.startMonth);
      selectValue(startYear, period?.startYear);
      selectValue(endMonth, period?.endMonth);
      selectValue(endYear, period?.endYear);
      current.checked = Boolean(period?.current);
      keepRaw(period ? "" : String(entry.date || "").trim());
      selectValue(el("exp-type"), entry.type);
      selectValue(badge, entry.badge);
      selectValue(colour, entry.badgeClass || "badge-blue");
      pairs.forEach(([, input]) => { input.value = ""; });
      sync();
    });

    form.addEventListener("reset", () => setTimeout(() => { keepRaw(""); sync(); }));

    // Runs before admin.js reads the form, so it saves the built date and any typed-in values.
    document.addEventListener("submit", (event) => {
      if (event.target !== form) return;
      date.value = compose();
      pairs.forEach(([select, input]) => {
        if (select.value === CUSTOM) selectValue(select, input.value);
      });
      sync();
    }, true);

    sync();
  }

  function init() {
    ["proj-tbody", "msg-tbody"].forEach(setupTableFilter);
    TRACKED.map((id) => document.getElementById(id)).filter(Boolean).forEach(setupDirtyTracking);
    setupExperienceForm();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
