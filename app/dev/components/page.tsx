import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ComponentDemos } from "./component-demos";
import { palette, sampleCode, sampleRows } from "./fixtures";

export const metadata: Metadata = { title: "Component preview" };

export default function ComponentPreview() {
  if (process.env.NODE_ENV !== "development") {
    notFound();
  }

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <h1>Component preview</h1>
          <p>Try Train-e’s shared controls, feedback states, and responsive layouts.</p>
        </div>
        <div className="hero-art" aria-hidden="true">
          <span />
        </div>
      </section>

      <ul className="palette" aria-label="Theme colors">
        {palette.map(({ name, dark, light, token }) => (
          <li key={name}>
            <span className={`swatch swatch-${token}`} aria-hidden="true" />
            <span>
              <strong>{name}</strong>
              <code className="palette-dark">{dark}</code>
              <code className="palette-light">{light}</code>
            </span>
          </li>
        ))}
      </ul>

      <ComponentDemos />

      <section className="panel layout-demo" aria-labelledby="layout-title">
        <h2 id="layout-title">Responsive content</h2>
        <p>Long titles wrap. Code and tables scroll inside their own regions.</p>
        <div className="content-grid">
          <div>
            <h3 id="code-title">Code sample</h3>
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll this region. */}
            <section className="scroll-region" aria-labelledby="code-title" tabIndex={0}>
              <pre>
                <code>{sampleCode}</code>
              </pre>
            </section>
          </div>
          <div>
            <h3 id="table-title">Sample activities</h3>
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll this region. */}
            <section className="scroll-region" aria-labelledby="table-title" tabIndex={0}>
              <table aria-labelledby="table-title">
                <thead>
                  <tr>
                    <th scope="col">Activity</th>
                    <th scope="col">Type</th>
                    <th scope="col">XP</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {sampleRows.map((row) => (
                    <tr key={row.title}>
                      <th scope="row">{row.title}</th>
                      <td>{row.type}</td>
                      <td>{row.xp}</td>
                      <td>{row.state}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </div>
      </section>
    </>
  );
}
