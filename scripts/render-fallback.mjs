import { readFileSync, writeFileSync } from 'node:fs';

const site = JSON.parse(readFileSync(new URL('../content/site.json', import.meta.url), 'utf8'));

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const paras = (list) => (list || []).map((p) => `<p>${esc(p)}</p>`).join('\n');

const chips = site.badges.map((b) => `
        <li class="chip ${esc(b.id)}"><b>${esc(b.mark)}</b><span>${esc(b.caption)}</span></li>`).join('');

const jobs = site.experience.map((job) => `
          <li>
            <div class="job-row"><b>${esc(job.org)}</b><span class="when">${esc(job.when)}</span></div>
            <div class="role">${esc(job.role)}</div>
            <p>${esc(job.summary)}</p>
          </li>`).join('');

const school = site.education.map((ed) => `
          <li>
            <div class="job-row"><b>${esc(ed.org)}</b></div>
            <div class="role">${esc(ed.role)}</div>
            <p>${esc(ed.summary)}</p>
          </li>`).join('');

const projectLinks = site.projects.map((p) => `
            <li><a href="/projects/${esc(p.slug)}" data-slug="${esc(p.slug)}">${esc(p.title)}</a></li>`).join('');

const projectArticles = site.projects.map((p) => `
            <article class="proj" id="project-${esc(p.slug)}" data-slug="${esc(p.slug)}">
              <h3>${esc(p.title)}</h3>
              <p class="meta">${esc([p.meta, p.year].filter(Boolean).join(' · '))}</p>
              <p>${esc(p.summary)}</p>
              <p>${esc(p.detail)}</p>
              <p><a class="out" href="${esc(p.href)}" target="_blank" rel="noreferrer">${esc(p.link)} ↗</a></p>
            </article>`).join('');

const essayLinks = site.writing.map((w) => `
            <li><a href="/writing/${esc(w.slug)}" data-slug="${esc(w.slug)}">${esc(w.title)}</a></li>`).join('');

const essays = site.writing.map((w) => `
            <article class="essay" id="essay-${esc(w.slug)}" data-slug="${esc(w.slug)}">
              <h3>${esc(w.title)}</h3>
              <p class="meta">${esc(w.date)} · ${esc(w.tag)}</p>
              ${paras(w.body)}
            </article>`).join('');

const contactLinks = site.contact.links.map((link) => {
  const external = /^https?:/.test(link.href);
  const attrs = [
    `href="${esc(link.href)}"`,
    external ? 'target="_blank" rel="noreferrer me"' : '',
    link.download ? 'download' : '',
  ].filter(Boolean).join(' ');
  return `
          <li><a ${attrs}><span class="kicker">${esc(link.label)}</span> ${esc(link.text)}</a></li>`;
}).join('');

const html = `
      <div class="editorial">
        <p class="kicker">${esc(site.role)}</p>
        <p class="lede">${esc(site.lede)}</p>
      </div>

      <section id="projects" data-page="projects" aria-labelledby="projects-title">
        <div class="frame monitor">
          <div class="bezel">
            <div class="screen">
              <p class="kicker">Projects</p>
              <h2 id="projects-title">On the monitor</h2>
              <div class="split">
                <ol class="chooser">${projectLinks}
                </ol>
                <div class="details">${projectArticles}
                </div>
              </div>
            </div>
          </div>
          <div class="neck" aria-hidden="true"></div>
          <button class="back" type="button">back to desk</button>
        </div>
      </section>

      <section id="writing" data-page="writing" aria-labelledby="writing-title">
        <div class="frame sketch">
          <div class="spread">
            <div class="page">
              <p class="kicker">Writing</p>
              <h2 id="writing-title">Sketchbook</h2>
              <p class="intro">${esc(site.writingIntro)}</p>
              <ol class="chooser">${essayLinks}
              </ol>
            </div>
            <div class="page details">${essays}
            </div>
          </div>
          <button class="back" type="button">back to desk</button>
        </div>
      </section>

      <section id="reading" data-page="reading" aria-labelledby="reading-title">
        <div class="frame book">
          <div class="spread single">
            <div class="page">
              <p class="kicker">${esc(site.reading.kicker)}</p>
              <h2 id="reading-title">${esc(site.reading.title)}</h2>
              <p>${esc(site.reading.summary)}</p>
              ${paras(site.reading.notes)}
            </div>
          </div>
          <button class="back" type="button">back to desk</button>
        </div>
      </section>

      <section id="work" data-page="work" aria-labelledby="work-title">
        <div class="frame dossier">
          <div class="paper">
            <p class="kicker">Work</p>
            <h2 id="work-title">Experience</h2>
            <ul class="chips">${chips}
            </ul>
            <h3>Work</h3>
            <ul class="jobs">${jobs}
            </ul>
            <h3>Education</h3>
            <ul class="jobs">${school}
            </ul>
          </div>
          <button class="back" type="button">back to desk</button>
        </div>
      </section>

      <section id="contact" data-page="contact" aria-labelledby="contact-title">
        <div class="frame card">
          <div class="pcb">
            <span class="pcb-led" aria-hidden="true"></span>
            <p class="kicker">Contact</p>
            <h2 id="contact-title">Say hi</h2>
            <p>${esc(site.contact.line)}</p>
            <ul class="links">${contactLinks}
            </ul>
          </div>
          <button class="back" type="button">back to desk</button>
        </div>
      </section>

      <footer class="colophon">© ${new Date().getFullYear()} ${esc(site.name)}</footer>
`;

const template = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const name = esc(site.name);
const desc = esc(site.description);
let next = template.replace(/<!-- FALLBACK:START -->[\s\S]*<!-- FALLBACK:END -->/, `<!-- FALLBACK:START -->${html}      <!-- FALLBACK:END -->`);
next = next
  .replace(/<title>[\s\S]*?<\/title>/, `<title>${name}</title>`)
  .replace(/(<meta name="description" content=")[^"]*(")/, `$1${desc}$2`)
  .replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${name}$2`)
  .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${desc}$2`)
  .replace(/(<a class="wordmark" href="\/">)[\s\S]*?(<\/a>)/, `$1${name}$2`);

if (!next.includes('id="projects"')) {
  console.error('fallback markers missing or replace failed');
  process.exit(1);
}
writeFileSync(new URL('../index.html', import.meta.url), next);
writeFileSync(new URL('../404.html', import.meta.url), next);
console.log('wrote index.html and 404.html');
