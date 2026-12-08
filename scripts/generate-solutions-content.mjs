import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cv = JSON.parse(fs.readFileSync(path.join(root, 'src/data/cv-ai-solutions.json'), 'utf8'));
const rootUrl = (process.env.SITE_URL || cv.rootCvUrl || 'https://happyliang12.github.io/cv/').replace(/\/+$/, '') + '/';
const solUrl = `${rootUrl}ai-solutions-platform/`;
const outDir = path.join(root, 'public/ai-solutions-platform');
const cvDir = path.join(outDir, 'cv');
fs.mkdirSync(cvDir, { recursive: true });

const esc = value => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

const email = cv.contact.email.trim();
const phone = (cv.contact.phone || '').trim();
const linkedin = cv.contact.linkedin.trim();
const github = cv.contact.github.trim();
const linkedinLabel = linkedin.replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
const githubLabel = github.replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');

const contactParts = [];
if (email) contactParts.push(`<a href="mailto:${esc(email)}">${esc(email)}</a>`);
if (phone) contactParts.push(`<a href="tel:${esc(phone.replace(/\s+/g, ''))}">${esc(phone)}</a>`);
contactParts.push(`<a href="${esc(solUrl)}">happyliang12.github.io/cv/ai-solutions-platform</a>`);
if (linkedin) contactParts.push(`<a href="${esc(linkedin)}">${esc(linkedinLabel)}</a>`);
if (github) contactParts.push(`<a href="${esc(github)}">${esc(githubLabel)}</a>`);

const contactPlain = [];
if (email) contactPlain.push(email);
if (phone) contactPlain.push(`Phone: ${phone}`);
contactPlain.push(`Profile & Interactive PoC: ${solUrl}`);
if (linkedin) contactPlain.push(`LinkedIn: ${linkedin}`);
if (github) contactPlain.push(`GitHub: ${github}`);

const resolveProjectUrl = rawUrl => {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('./')) return `${solUrl}${rawUrl.slice(2)}`;
  return rawUrl;
};

const experienceHtml = cv.experience.map(job => `
  <section class="job">
    <div class="job-head">
      <h3>${esc(job.role)} — ${esc(job.company)}</h3>
      <span class="dates">${esc(job.location)} · ${esc(job.period)}</span>
    </div>
    <ul>${(job.cvBullets || job.bullets).map(b => `<li>${esc(b)}</li>`).join('')}</ul>
  </section>`).join('');

const experienceText = cv.experience.map(job => {
  const bullets = (job.cvBullets || job.bullets).map(b => `  - ${b}`).join('\n');
  return `${job.company} — ${job.role}\n${job.location} | ${job.period}\n${bullets}`;
}).join('\n\n');

const projectsHtml = cv.projects.map(project => {
  const fullUrl = resolveProjectUrl(project.url);
  const linkTag = fullUrl
    ? ` — <a href="${esc(fullUrl)}">${project.url.startsWith('./') ? 'interactive prototype' : 'repository'}</a>`
    : '';
  return `
  <section class="project">
    <h3>${esc(project.name)}${linkTag}</h3>
    <p class="meta">${esc(project.meta)}</p>
    <p>${esc(project.cvDescription || project.description)}</p>
  </section>`;
}).join('');

const projectsText = cv.projects.map(project => {
  const fullUrl = resolveProjectUrl(project.url);
  return `${project.name} (${project.meta})${fullUrl ? `\n${fullUrl}` : ''}\n${project.cvDescription || project.description}`;
}).join('\n\n');

const educationHtml = cv.education.map(item =>
  `<li><strong>${esc(item.degree)}</strong> — ${esc(item.school)} <span class="dates">${esc(item.period)}</span></li>`
).join('');

const skillsHtml = cv.coreSkills.map(skill => {
  const colonIdx = skill.indexOf(':');
  if (colonIdx > 0) {
    const head = esc(skill.slice(0, colonIdx + 1));
    const rest = esc(skill.slice(colonIdx + 1));
    return `<li><strong>${head}</strong>${rest}</li>`;
  }
  return `<li>${esc(skill)}</li>`;
}).join('');

const cvHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(cv.name)} — ${esc(cv.role)} CV</title>
<meta name="description" content="CV of ${esc(cv.name)}, ${esc(cv.role)} in Hong Kong.">
<meta name="robots" content="noindex,nofollow">
<link rel="icon" type="image/svg+xml" href="../../favicon.svg">
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #fcfcfb; color: #16171a; font-family: Georgia, "Times New Roman", serif; line-height: 1.55; }
  .top { display: flex; justify-content: space-between; gap: 16px; align-items: baseline; max-width: 820px; margin: 0 auto; padding: 22px 28px 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; letter-spacing: .1em; text-transform: uppercase; color: #64645d; }
  .top a { color: #2c5f4f; text-decoration: none; }
  .top button { border: 1px solid #c9c9c0; background: transparent; color: #16171a; font: inherit; letter-spacing: .08em; text-transform: uppercase; padding: 6px 10px; cursor: pointer; }
  main { max-width: 820px; margin: 0 auto; padding: 26px 28px 64px; }
  h1 { font-family: "Instrument Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-size: clamp(34px, 5vw, 44px); font-weight: 500; letter-spacing: -.035em; line-height: 1.05; margin: 0 0 6px; }
  .role { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #2c5f4f; font-size: 10px; letter-spacing: .13em; text-transform: uppercase; margin: 0 0 12px; }
  .contact { font-size: 13px; color: #4a4a43; margin: 0 0 3px; }
  .contact a { color: #2c5f4f; }
  h2 { font-family: "Instrument Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-size: 15px; font-weight: 600; letter-spacing: .1em; text-transform: uppercase; margin: 34px 0 10px; padding-bottom: 6px; border-bottom: 1px solid #c9c9c0; }
  p, li { font-size: 13.5px; color: #33332e; }
  ul { margin: 6px 0 0; padding-left: 18px; }
  li { margin-bottom: 5px; }
  .job { margin: 0 0 18px; }
  .job-head { display: flex; justify-content: space-between; gap: 16px; align-items: baseline; flex-wrap: wrap; }
  h3 { font-family: "Instrument Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-size: 15px; font-weight: 600; margin: 0 0 4px; letter-spacing: -.01em; }
  .dates { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #64645d; font-size: 9px; letter-spacing: .05em; text-transform: uppercase; white-space: nowrap; }
  .meta { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #64645d; font-size: 9px; letter-spacing: .05em; text-transform: uppercase; margin: 0 0 4px; }
  .project { margin: 0 0 16px; }
  .project p { margin: 0 0 4px; }
  .project a { color: #2c5f4f; }
  .pdf-link { margin-top: 30px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; letter-spacing: .06em; text-transform: uppercase; }
  .pdf-link a { color: #2c5f4f; }
  footer { max-width: 820px; margin: 0 auto; padding: 0 28px 36px; color: #64645d; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 9px; letter-spacing: .07em; text-transform: uppercase; }
  @media print {
    * { letter-spacing: 0 !important; }
    body { background: #fff; color: #000; }
    .top, .no-print, footer { display: none !important; }
    main { max-width: none; padding: 0; }
    a { color: inherit; text-decoration: none; }
    h1 { font-size: 25pt; margin-bottom: 3px; }
    .role { font-size: 8pt; margin-bottom: 6px; }
    .contact { font-size: 8.3pt; margin-bottom: 1px; }
    p, li { font-size: 8.85pt; line-height: 1.32; }
    ul { margin-top: 2px; }
    li { margin-bottom: 2px; }
    h2, h3 {
      font-family: Arial, Helvetica, sans-serif !important;
      text-transform: none !important;
    }
    h2 { font-size: 10.2pt; margin: 11px 0 4px; padding-bottom: 2px; border-color: #999; }
    h3 { font-size: 10pt; margin-bottom: 1px; }
    .dates, .meta { font-size: 7pt; }
    .job, .project { margin-bottom: 8.5px; break-inside: avoid; }
    @page { margin: 11mm 13mm; }
  }
</style>
</head>
<body>
<header class="top no-print">
  <a href="../">← Solutions Profile</a>
  <span>CV · AI Solutions &amp; Platform</span>
  <button type="button" onclick="window.print()">Print / Save as PDF</button>
</header>
<main>
  <h1>${esc(cv.name)}</h1>
  <p class="role">${esc(cv.role)} — ${esc(cv.location)}</p>
  <p class="contact">${contactParts.join(' · ')}</p>

  <h2>Summary</h2>
  <p>${esc(cv.summaryLong)}</p>

  <h2>Core Skills</h2>
  <ul>${skillsHtml}</ul>

  <h2>Experience</h2>${experienceHtml}

  <h2>Selected Projects</h2>${projectsHtml}

  <h2>Education</h2>
  <ul>${educationHtml}</ul>

  <p class="pdf-link no-print"><a href="../Happy-Liang-AI-Solutions-CV.pdf">Download PDF</a> · <a href="../poc/">Interactive Aria Prototype</a> · <a href="../cv.txt">Plain text</a></p>
</main>
<footer>${esc(cv.name)} · ${esc(cv.location)}</footer>
</body>
</html>`;

fs.writeFileSync(path.join(cvDir, 'index.html'), cvHtml);

const baseStyles = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8');
const solStyles = fs.readFileSync(path.join(root, 'src/solutions/solutions.css'), 'utf8');

let snapshotBody;
const { createServer } = await import('vite');
const vite = await createServer({
  root,
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error'
});
try {
  const { StaticSolutionsCv } = await vite.ssrLoadModule('/src/solutions/StaticSolutionsCv.tsx');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  snapshotBody = renderToStaticMarkup(createElement(StaticSolutionsCv));
} finally {
  await vite.close();
}

const absolutize = html => html
  .replaceAll('href="/cv/', `href="${rootUrl}`)
  .replaceAll('src="/cv/', `src="${rootUrl}`)
  .replaceAll('href="/', `href="${rootUrl}`)
  .replaceAll('src="/', `src="${rootUrl}`);

const snapshotHtml = `<!doctype html>
<html lang="en" data-mode="full">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(cv.name)} — ${esc(cv.role)}</title>
<meta name="description" content="CV of ${esc(cv.name)}, ${esc(cv.role)} in Hong Kong.">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#fcfcfb">
<link rel="icon" type="image/svg+xml" href="${rootUrl}favicon.svg">
<style>
${baseStyles}
${solStyles}
@media (max-width: 1100px) {
  .top { position: static; }
  .top-inner { height: auto; flex-wrap: wrap; padding-top: 12px; padding-bottom: 6px; row-gap: 0; }
  .top .nav { display: flex; flex-wrap: wrap; align-items: center; gap: 0 16px; width: 100%; margin-left: 0; }
  .top .nav a { min-height: 40px; font-size: 12.5px; }
  .top::after { display: none; }
  html { scroll-padding-top: 16px; }
}
</style>
</head>
<body>
${absolutize(snapshotBody)}
</body>
</html>`;

fs.writeFileSync(path.join(outDir, 'Happy-Liang-AI-Solutions-CV.html'), snapshotHtml);

const cvText = `${cv.name}
${cv.role} — ${cv.location}
${contactPlain.join('\n')}

SUMMARY
${cv.summaryLong}

CORE SKILLS
${cv.coreSkills.map(skill => `- ${skill}`).join('\n')}

EXPERIENCE
${experienceText}

SELECTED PROJECTS
${projectsText}

EDUCATION
${cv.education.map(item => `${item.degree} — ${item.school} (${item.period})`).join('\n')}
`;
fs.writeFileSync(path.join(outDir, 'cv.txt'), cvText);

console.log('generated public/ai-solutions-platform/{cv/index.html, Happy-Liang-AI-Solutions-CV.html, cv.txt}');
