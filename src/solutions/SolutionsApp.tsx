import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import cv from '../data/cv-ai-solutions.json';
import { groupCount, toolCount } from '../data/knowledgeGraph';
import { useHoverIntent } from '../hooks/useHoverIntent';
import { useInView } from '../hooks/useInView';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useMinimalMode, type Mode } from '../hooks/useMinimalMode';
import { usePageVisible } from '../hooks/usePageVisible';
import { usePointerGlass } from '../hooks/usePointerGlass';
import { StaticSkills } from '../static/StaticSkills';
import { GraphInspector } from '../components/GraphInspector';
import { SceneBoundary } from '../components/SceneBoundary';
import { Section } from '../components/Section';
import { SkillExplorer } from '../components/SkillExplorer';
import { StaticMap } from '../components/StaticMap';

const KnowledgeGraphScene = lazy(() => import('../scene/KnowledgeGraphScene'));

const base = import.meta.env.BASE_URL;
const solBase = `${base}ai-solutions-platform/`;

export const solutionsSections: Array<[string, string]> = [
  ['delivery', 'Solutions Focus'],
  ['experience', 'Experience'],
  ['analytics', 'Analytics & ML'],
  ['control-tower', 'LLMOps & Governance'],
  ['projects', 'Projects'],
  ['contact', 'Contact']
];

function SolutionsHeader({ mode, onToggle }: { mode: Mode; onToggle: () => void }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState('');
  const header = useRef<HTMLElement>(null);
  const menu = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (mode !== 'full') return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const anchorOffset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
      const atPageEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      const current = solutionsSections.filter(([id]) => {
        const element = document.getElementById(id);
        return element && element.getBoundingClientRect().top <= anchorOffset + 2;
      }).at(-1);
      setActive(atPageEnd ? 'contact' : current?.[0] ?? '');
    };
    const scroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', scroll, { passive: true });
    window.addEventListener('resize', scroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', scroll);
      window.removeEventListener('resize', scroll);
    };
  }, [mode]);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        menu.current?.focus();
      }
    };
    const outside = (event: PointerEvent) => {
      if (!header.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', dismiss);
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('keydown', dismiss);
      document.removeEventListener('pointerdown', outside);
    };
  }, [open]);

  return (
    <header ref={header} className={`top${mode === 'minimal' ? ' is-minimal' : ''}`}>
      <div className="top-inner">
        <a className="brand" href="#top" aria-label="LIANG Yee Ching (Happy) — back to top" onClick={() => setOpen(false)}>
          <span className="brand-mark" aria-hidden="true"><span /><span /><span /><span /></span>
          <span className="brand-full">LIANG YEE CHING (HAPPY)</span>
          <span className="brand-short" aria-hidden="true">HAPPY LIANG</span>
        </a>
        {mode === 'full' && (
          <nav className={`nav${open ? ' is-open' : ''}`} id="section-nav" aria-label="Sections">
            {solutionsSections.map(([id, label]) => (
              <a key={id} href={`#${id}`} aria-current={active === id ? 'location' : undefined} onClick={() => setOpen(false)}>{label}</a>
            ))}
          </nav>
        )}
        <div className="top-actions">
          <a className="mode-toggle" href={`${solBase}poc/index.html`} title="Open interactive Aria Conductor prototype">
            <span>Interactive PoC ↗</span>
          </a>
          <button
            className="mode-toggle"
            type="button"
            aria-pressed={mode === 'minimal'}
            aria-label="Minimal mode"
            title={mode === 'minimal' ? 'Show the full portfolio' : 'Switch to minimal view — less content, no 3D'}
            onClick={() => { setOpen(false); onToggle(); }}
          >
            <svg className="minimal-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <rect x="4.5" y="4.5" width="15" height="15" rx="3" />
              <path d="M8 9h8M8 12h8M8 15h5" />
            </svg>
            <span>Minimal</span>
          </button>
          <a className="cv-link" href={`${solBase}Happy-Liang-AI-Solutions-CV.pdf`} download title="Download Tailored CV (PDF)" aria-label="Download Tailored CV (PDF)">
            <span>PDF</span>
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M10 3v10m-4-4 4 4 4-4M4 14v3h12v-3" /></svg>
          </a>
          {mode === 'full' && (
            <button ref={menu} className="nav-menu" type="button" aria-label={open ? 'Close section navigation' : 'Open section navigation'} aria-expanded={open} aria-controls="section-nav" onClick={event => {
              setOpen(!open);
              if (!open && event.detail === 0) {
                requestAnimationFrame(() => header.current?.querySelector<HTMLAnchorElement>('#section-nav a')?.focus());
              }
            }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                {open ? <path d="m6 6 12 12M6 18 18 6" /> : <path d="M4 8h16M4 16h16" />}
              </svg>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

export function SolutionsHero({ staticSkills = false }: { staticSkills?: boolean }) {
  const sceneRef = useRef<HTMLElement | null>(null);
  const desktop = useMediaQuery('(min-width: 981px)');
  const wide = useMediaQuery('(min-width: 1200px)');
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const touch = useMediaQuery('(pointer: coarse)');
  const pageVisible = usePageVisible();
  const sceneInView = useInView(sceneRef, '160px');
  const [selected, setSelected] = useState<string | null>(null);
  const { hovered, onHover, clearHover } = useHoverIntent();
  const [sceneFailed, setSceneFailed] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const useR3F = !staticSkills && desktop && !reduced && !touch && !sceneFailed;

  useEffect(() => { clearHover(); }, [useR3F, clearHover]);

  const selectNode = (id: string | null) => {
    clearHover();
    if (id === null) setResetKey(current => current + 1);
    setSelected(current => current === id ? null : id);
  };

  return (
    <section className="hero" id="top" aria-label="Introduction">
      <div className="wrap">
        <div className="hero-grid">
          <div className="hero-copy glass-surface">
            <p className="kicker mono rise">{cv.name} <span className="kicker-divider">/</span> Hong Kong</p>
            <h1 className="rise" style={{ animationDelay: '0.06s' }}>
              AI Solutions &amp;{' '}<br /><span className="hero-emphasis">Platform Engineer</span>
            </h1>
            <p className="lede rise" style={{ animationDelay: '0.12s' }}>{cv.summaryLong}</p>
            <div className="actions rise" style={{ animationDelay: '0.2s' }}>
              <a className="text-link primary" href={`${solBase}poc/index.html`}>Launch Interactive PoC<span className="arrow" aria-hidden="true">↗</span></a>
              <a className="text-link" href={`${solBase}Happy-Liang-AI-Solutions-CV.pdf`} download>Download PDF CV<span className="arrow" aria-hidden="true">↓</span></a>
              <a className="text-link" href="#experience">Read Experience<span className="arrow" aria-hidden="true">↘</span></a>
            </div>
          </div>
          <figure className={`hero-scene${useR3F ? '' : ' is-explorer'}`} ref={sceneRef} aria-label="Technical skill map">
            {staticSkills ? (
              <StaticSkills />
            ) : useR3F ? (
              <div className="scene-frame" onPointerLeave={() => { onHover(null); document.body.style.cursor = ''; }}>
                <div className="scene-heading"><span className="mono">The skill map</span><span>{groupCount} groups <span className="scene-heading-dot">·</span> {toolCount} tools</span></div>
                <div className="scene-canvas">
                  <SceneBoundary fallback={<StaticMap variant="desktop" />} onError={() => setSceneFailed(true)}>
                    <Suspense fallback={<StaticMap variant="desktop" />}>
                      <KnowledgeGraphScene paused={!pageVisible || !sceneInView} selected={selected} hovered={hovered} wide={wide} resetKey={resetKey} onHover={onHover} onSelect={selectNode} />
                    </Suspense>
                  </SceneBoundary>
                </div>
                <GraphInspector selected={selected} hovered={hovered} onSelect={selectNode} />
                <figcaption className="scene-foot"><span className="scene-legend"><span className="legend-dot live" aria-hidden="true" />Tools → skills → capabilities</span><span>Drag to rotate · select to explore</span></figcaption>
              </div>
            ) : <SkillExplorer selected={selected} onSelect={setSelected} />}
          </figure>
        </div>
        <dl className="stats">
          {cv.metrics.map(metric => (
            <div key={metric.label}>
              <dt>{metric.label}</dt>
              <dd>{metric.value}<small>{metric.note}</small></dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

export function SolutionsBody() {
  const aria = cv.projects.find(project => project.name === 'aria-conductor');
  const linkedin = cv.contact.linkedin.trim();
  const email = cv.contact.email.trim();
  const phone = cv.contact.phone.trim();

  return (
    <>
      <Section
        id="delivery"
        label="Solutions Focus"
        title="Rapid executive prototypes matured into reliable production systems."
      >
        <div className="solutions-pillars">
          {cv.pillars.map(pillar => (
            <article className="solutions-pillar" key={pillar.tag}>
              <div className="solutions-pillar-tag mono">{pillar.tag}</div>
              <h3>{pillar.title}</h3>
              <p>{pillar.body}</p>
            </article>
          ))}
        </div>

        <div className="poc-callout">
          <div className="poc-callout-head">
            <span className="poc-badge mono">
              <span className="poc-badge-dot" aria-hidden="true" />
              Interactive Control Tower Prototype · Asset Management &amp; Executive Ops
            </span>
            <span className="mono poc-meta-note">Synthetic Portfolio Data · Light &amp; Dark Theme</span>
          </div>
          <h3>Control Tower — From Analytics &amp; Gates to Executive Decks</h3>
          <p>
            An interactive Control Tower workspace demonstrating how custodian PDF statements, market data feeds, and 90-day cash commitments run as governed workflows: deterministic Python models handle reconciliation, Light-ML anomaly quarantine, and cashflow stress forecasting; role-based and quorum gates govern sign-off; and an embedded deck studio compiles editable single-file HTML/PDF executive briefings.
          </p>
          <div className="poc-flow-strip">
            <div className="poc-step">
              <span className="poc-step-num mono">01 · Data Pipeline</span>
              <span className="poc-step-title">PDF &amp; Ledger Reconcile</span>
              <span className="poc-step-sub">Structured extraction with line-level PDF citations.</span>
            </div>
            <div className="poc-step">
              <span className="poc-step-num mono">02 · Light ML</span>
              <span className="poc-step-title">Feed Anomaly Triage</span>
              <span className="poc-step-sub">Rolling Z-score separates stale vendor feeds from real moves.</span>
            </div>
            <div className="poc-step">
              <span className="poc-step-num mono">03 · Forecasting</span>
              <span className="poc-step-title">90-Day Runway &amp; What-If</span>
              <span className="poc-step-sub">Interactive stress model for cashflow &amp; commitments.</span>
            </div>
            <div className="poc-step">
              <span className="poc-step-num mono">04 · Governance</span>
              <span className="poc-step-title">Approval → Executive Deck</span>
              <span className="poc-step-sub">Human sign-off, LLMOps rollback &amp; HTML export.</span>
            </div>
          </div>
          <div className="poc-cta-row">
            <a className="poc-button" href={`${solBase}poc/index.html`}>
              <span>Launch Interactive Control Tower PoC</span>
              <span aria-hidden="true">→</span>
            </a>
            <span className="mono poc-meta-note">Includes Overview · Decision Gates · 90d Forecast Simulator · Executive Deck Studio</span>
          </div>
        </div>
      </Section>

      <Section
        id="experience"
        label="Experience"
        title="Hands-on AI delivery, data pipelines, and enterprise transformation."
      >
        {cv.experience.map(job => (
          <article className="job" key={job.company}>
            <div className="job-meta">
              <span className="mono">{job.period}</span>
              <span className="mono">{job.location}</span>
            </div>
            <div>
              <h3>
                {job.role} <span>— {job.company}</span>
              </h3>
              <ul>
                {(job.cvBullets || job.bullets).map(bullet => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>
            </div>
          </article>
        ))}

        <div className="stack-block">
          <div className="subhead mono">Core skills</div>
          <div className="stack-grid">
            {cv.coreSkills.map(skill => {
              const colon = skill.indexOf(':');
              const head = colon > 0 ? skill.slice(0, colon + 1) : skill;
              const rest = colon > 0 ? skill.slice(colon + 1) : '';
              return (
                <div className="stack-item" key={skill}>
                  <div className="mono stack-label">{head}</div>
                  {rest && <div className="stack-items">{rest}</div>}
                </div>
              );
            })}
          </div>
          <p className="stack-practices mono">Rapid prototyping · CI/CD &amp; E2E testing · LLMOps · Scrum Master · Executive stakeholder alignment</p>
        </div>

        <div className="education-block">
          <div className="subhead mono">Education</div>
          {cv.education.map(item => (
            <div className="education-row" key={item.degree}>
              <span>{item.degree} — {item.school}</span>
              <span className="mono">{item.period}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section
        id="analytics"
        label="Analytics & Light ML"
        title="Deterministic analytics where math matters; cited agents where synthesis matters."
      >
        <p>{cv.analyticsBridge.body}</p>
        <div className="analytics-pipeline" role="list" aria-label="Decision pipeline architecture">
          <div className="analytics-node" role="listitem">
            <span className="analytics-node-tag mono">Stage 1 · Data Eng</span>
            <strong>Ingest &amp; Reconcile</strong>
            <span>Idempotent API/PDF pipelines, schema checks, and cross-ledger diffing.</span>
          </div>
          <div className="analytics-node" role="listitem">
            <span className="analytics-node-tag mono">Stage 2 · Python ML</span>
            <strong>Anomaly &amp; Forecast</strong>
            <span>Explainable anomaly filters and 90-day scenario forecast curves.</span>
          </div>
          <div className="analytics-node" role="listitem">
            <span className="analytics-node-tag mono">Stage 3 · RAG Agent</span>
            <strong>Grounded Synthesis</strong>
            <span>Milvus vector search + knowledge graph with mandatory citations.</span>
          </div>
          <div className="analytics-node" role="listitem">
            <span className="analytics-node-tag mono">Stage 4 · Executive UI</span>
            <strong>Dashboard &amp; Brief</strong>
            <span>Low-latency views, human sign-off, and automated executive decks.</span>
          </div>
        </div>
        <table className="proof">
          <caption>Production engineering &amp; analytics principles</caption>
          <thead>
            <tr>
              <th scope="col">Layer</th>
              <th scope="col">How it operates in production</th>
            </tr>
          </thead>
          <tbody>
            {cv.analyticsBridge.stages.map(row => (
              <tr key={row.area}>
                <td>{row.area}</td>
                <td>{row.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section
        id="control-tower"
        label="LLMOps & Governance"
        title="Humans decide, agents execute, governance stays human, operations stay traceable."
      >
        <p>{cv.controlTower.intro}</p>
        <ul className="caps">
          {cv.controlTower.capabilities.map(capability => (
            <li className="cap" key={capability.name}>
              <span>{capability.name}</span>
              <span className="mono">{capability.meta}</span>
            </li>
          ))}
        </ul>
        {aria?.url && (
          <p className="note open-source-note">
            <span className="mono">Open source</span> · <a href={aria.url} target="_blank" rel="noopener noreferrer">{aria.name}</a> — {cv.controlTower.openSource}
          </p>
        )}
      </Section>

      <Section
        id="projects"
        label="Selected Projects"
        title="Interactive decision prototype, open-source tooling, and production pipelines."
      >
        <div className="projects">
          {cv.projects.map(project => {
            const isLocal = project.url.startsWith('./');
            const rel = project.url.slice(2);
            const href = isLocal ? `${solBase}${rel.endsWith('/') ? rel + 'index.html' : rel}` : project.url;
            const label = ('linkLabel' in project && project.linkLabel) ? project.linkLabel : 'View repository ↗';
            return (
              <article className="project" key={project.name}>
                <div>
                  <h3>{project.name}</h3>
                  <div className="meta mono">{project.meta}</div>
                  <p>{project.cvDescription || project.description}</p>
                  {project.url && (
                    <a
                      className="project-link mono"
                      href={href}
                      target={isLocal ? undefined : '_blank'}
                      rel={isLocal ? undefined : 'noopener noreferrer'}
                    >
                      {label}
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </Section>

      <Section
        id="contact"
        label="Contact"
        title="Contact details."
        className="contact"
      >
        <p>Prepared for senior AI solutions, executive decision-support, and platform engineering conversations.</p>
        <div className="contact-actions">
          {email && (
            <a className="text-link primary" href={`mailto:${email}`}>{email}</a>
          )}
          {phone && (
            <a className="text-link" href={`tel:${phone.replace(/\s+/g, '')}`}>{phone}</a>
          )}
          <a className="text-link" href={`${solBase}poc/index.html`}>
            Interactive PoC ↗
          </a>
          <a
            className="text-link"
            href={cv.contact.github}
            target="_blank"
            rel="me noopener noreferrer"
          >
            GitHub ↗
          </a>
          {linkedin && (
            <a
              className="text-link"
              href={linkedin}
              target="_blank"
              rel="me noopener noreferrer"
            >
              LinkedIn ↗
            </a>
          )}
          <a className="text-link" href={`${solBase}Happy-Liang-AI-Solutions-CV.pdf`} download>
            Download CV · PDF
          </a>
          <a className="text-link" href={`${solBase}Happy-Liang-AI-Solutions-CV.html`} download>
            Download CV · HTML
          </a>
          <a className="text-link" href={`${solBase}cv.txt`}>Download CV · txt</a>
        </div>
      </Section>
    </>
  );
}

function SolutionsMinimalView() {
  const email = cv.contact.email.trim();
  const phone = cv.contact.phone.trim();
  const linkedin = cv.contact.linkedin.trim();

  return (
    <section className="minimal" aria-label="Minimal summary">
      <div className="wrap minimal-inner glass-surface">
        <div className="minimal-head">
          <p className="kicker mono">{cv.name} <span className="kicker-divider">/</span> {cv.location}</p>
          <h1>{cv.role}</h1>
          <p className="minimal-summary">{cv.summary}</p>
          <p className="minimal-proof mono">7+ YRS HANDS-ON AI &amp; DATA · RAPID PROTOTYPE → PRODUCTION · 30+ SERVICES · RAG + LIGHT ML + LLMOPS</p>
        </div>

        <div className="min-section">
          <h2 className="min-label">Interactive Case Study</h2>
          <div className="min-project">
            <div className="min-project-head">
              <span className="min-project-name"><a href={`${solBase}poc/index.html`}>Control Tower · Asset Management &amp; Executive Ops ↗</a></span>
              <span className="min-project-meta mono">ANALYTICS · FORECASTING · GOVERNANCE</span>
            </div>
            <p>Multi-source PDF &amp; ledger reconciliation, light-ML feed anomaly triage, interactive 90-day scenario forecast, human-in-the-loop approval, and one-click executive brief export.</p>
          </div>
        </div>

        <div className="min-section">
          <h2 className="min-label">Focus</h2>
          <div className="min-focus">
            <div className="min-focus-row"><span className="min-focus-label">AI &amp; RAG</span><span>Agentic workflows, Milvus vector search + knowledge graphs, MCP tool orchestration, mandatory source citations.</span></div>
            <div className="min-focus-row"><span className="min-focus-label">Data &amp; ML</span><span>Python APIs &amp; ETL, unstructured document extraction, reconciliation analytics, anomaly detection, scenario forecasting.</span></div>
            <div className="min-focus-row"><span className="min-focus-label">LLMOps</span><span>Versioned definitions, evaluation gates, private endpoint routing, latency/cost telemetry, rollback, and operational runbooks.</span></div>
            <div className="min-focus-row"><span className="min-focus-label">Exec UI</span><span>Decision-ready React dashboards, Metabase/Grafana operational views, and automated single-file HTML/PDF executive decks.</span></div>
          </div>
        </div>

        <div className="min-section">
          <h2 className="min-label">Experience</h2>
          <ul className="min-rows">
            {cv.experience.map(job => (
              <li className="min-row" key={job.company}>
                <span><span className="min-role">{job.role}</span> <span className="min-company">— {job.company}</span></span>
                <span className="min-period mono">{job.period}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="min-section">
          <h2 className="min-label">Contact &amp; Downloads</h2>
          <div className="min-contact-links">
            <a className="text-link primary" href={`mailto:${email}`}>{email}</a>
            <a className="text-link" href={`tel:${phone.replace(/\s+/g, '')}`}>{phone}</a>
            <a className="text-link" href={`${solBase}poc/index.html`}>Interactive PoC ↗</a>
            <a className="text-link" href={`${solBase}Happy-Liang-AI-Solutions-CV.pdf`} download>Download CV · PDF</a>
            <a className="text-link" href={`${solBase}Happy-Liang-AI-Solutions-CV.html`} download>Download CV · HTML</a>
            <a className="text-link" href={`${solBase}cv.txt`}>Download CV · txt</a>
            <a className="text-link" href={cv.contact.github} target="_blank" rel="me noopener noreferrer">GitHub ↗</a>
            <a className="text-link" href={linkedin} target="_blank" rel="me noopener noreferrer">LinkedIn ↗</a>
          </div>
        </div>
      </div>
    </section>
  );
}

export default function SolutionsApp() {
  const { mode, toggle } = useMinimalMode();
  const main = useRef<HTMLElement>(null);
  usePointerGlass(main, mode);

  const handleToggle = () => {
    toggle();
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <SolutionsHeader mode={mode} onToggle={handleToggle} />
      <main ref={main} id="main" tabIndex={-1}>
        {mode === 'minimal' ? (
          <SolutionsMinimalView />
        ) : (
          <>
            <SolutionsHero />
            <SolutionsBody />
          </>
        )}
      </main>
    </>
  );
}
