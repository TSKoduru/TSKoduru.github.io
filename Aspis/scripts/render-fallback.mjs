// Renders content/site.json into index.html's text version and copies it to 404.html. `<field>Plain` overrides desk-only wording.
import { readFileSync, writeFileSync } from "node:fs";

const file = (name) => new URL(`../${name}`, import.meta.url);
const BASE = "/Aspis";
const site = JSON.parse(readFileSync(file("content/site.json")));
const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => `&${{ "&": "amp", "<": "lt", ">": "gt", '"': "quot" }[c]};`);
const pl = (o, k) => o[`${k}Plain`] ?? o[k];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const a = (href, label) => (href ? `<a href="${esc(/^\//.test(href) ? BASE + href : href)}">${esc(label)}</a>` : esc(label));
const each = (items, f) => items.map(f).join("");
const name = (n, href) => `<span class="n">${a(href, n)}</span>`;
const row = (n, s, d, href) => `<li><span>${name(n, href)}${s ? `<span class="s">${esc(s)}</span>` : ""}</span>${d ? `<span class="d">${esc(d)}</span>` : ""}</li>`;
const section = (id, title, body) => `<section id="${id}"><h2>${esc(title)}</h2>${body}</section>`;
const list = (id, rows) => section(id, site.sections[id]?.title || cap(id), `<ul>${rows}</ul>`);
const { projects, work, writing, reading, contact } = site.sections;
const [cv, ext] = contact.resume.label.split(".");

const html = `<main id="fallback" class="fallback"><header><h1>${esc(site.name)}</h1></header>
${section("about", "About", `<p>${esc(pl(site.notes.about, "text"))}</p>`)}
${list("work", each(work.items, (w) => row(w.org, w.role, w.dates) + each(w.points, (x) => `<li class="sub">${esc(x)}</li>`)))}
${list("projects", each(projects.items, (x) => row(x.name, x.summary, x.year, x.links?.[0]?.href)))}
${list("writing", writing.items.length ? each(writing.items, (e) => e.body
    ? `<li><details><summary>${name(e.title)}${e.date ? `<span class="d">${esc(e.date)}</span>` : ""}</summary><div class="essay"><p class="s">${esc(pl(e, "summary"))}</p>${each(e.body, (x) => `<p>${esc(x)}</p>`)}</div></details></li>`
    : row(e.title, pl(e, "summary"), e.date, e.href)) : `<li class="sub">${esc(pl(writing, "empty"))}</li>`)}
${list("reading", row(reading.goal.title, pl(reading.goal, "note")) + each(reading.past, (b) => row(b.title, b.author)))}
${list("hobbies", each(Object.values(site.drawer.items), (i) => row(i.title, pl(i, "text"))))}
${list("contact", row("Email", contact.email, "", `mailto:${contact.email}`) + each(contact.links, (l) => row(cap(l.label), l.href.replace(/^https?:\/\/(www\.)?/, ""), "", l.href)) + row(cap(cv), ext?.toUpperCase(), "", contact.resume.href))}</main>`;

const out = readFileSync(file("index.html"), "utf8")
  .replace(/(<!-- fallback:start -->)[\s\S]*?(<!-- fallback:end -->)/, (_, start, end) => start + html + end)
  .replace(/(<meta name="description" content=")[^"]*/, (_, tag) => tag + esc(site.description));
for (const page of ["index.html", "404.html", "projects/index.html", "work/index.html", "writing/index.html", "reading/index.html", "contact/index.html"]) {
  writeFileSync(file(page), out);
}
console.log("fallback rendered into index.html, 404.html, and per-route pages");
