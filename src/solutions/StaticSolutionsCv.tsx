import { SolutionsBody, SolutionsHero, solutionsSections } from './SolutionsApp';

export function StaticSolutionsCv() {
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <div className="top-inner">
          <a className="brand" href="#top" aria-label="LIANG Yee Ching (Happy) — back to top">
            <span className="brand-mark" aria-hidden="true"><span /><span /><span /><span /></span>
            <span className="brand-full">LIANG YEE CHING (HAPPY)</span>
            <span className="brand-short" aria-hidden="true">HAPPY LIANG</span>
          </a>
          <nav className="nav" id="section-nav" aria-label="Sections">
            {solutionsSections.map(([id, label]) => (
              <a key={id} href={`#${id}`}>{label}</a>
            ))}
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <SolutionsHero staticSkills />
        <SolutionsBody />
      </main>
    </>
  );
}
