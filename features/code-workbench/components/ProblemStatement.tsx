"use client";

import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { PublicProblem } from "../types/workbench";

export function ProblemStatement({
  problem,
  pickSample,
}: {
  problem: PublicProblem;
  pickSample?: (index: number) => void;
}) {
  const [copied, setCopied] = useState<number>();
  return (
    <>
      <h2>{problem.title}</h2>
      <div className="cw-metadata">
        {problem.difficulty && <span className="cw-pill">{problem.difficulty}</span>}
        {problem.tags.map((tag) => (
          <span className="cw-pill" key={tag}>
            {tag}
          </span>
        ))}
      </div>
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{problem.statement}</ReactMarkdown>
      {problem.constraints && (
        <>
          <h3>Constraints</h3>
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{problem.constraints}</ReactMarkdown>
        </>
      )}
      {problem.cases.map((sample, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: Duplicate sample inputs are valid and ordered.
        <section className="cw-sample" key={`${index}-${sample.input}`}>
          <div className="cw-row">
            <h3>Example {index + 1}</h3>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(sample.input);
                  setCopied(index);
                } catch {
                  setCopied(undefined);
                }
              }}
            >
              {copied === index ? "Copied" : "Copy input"}
            </button>
            {pickSample && (
              <button type="button" onClick={() => pickSample(index)}>
                Use input
              </button>
            )}
          </div>
          <span>Input</span>
          <pre>{sample.input}</pre>
          <span>Expected output</span>
          <pre>{sample.expectedOutput}</pre>
        </section>
      ))}
      <p className="cw-meta">
        {problem.timeMs} ms · {problem.memoryMb} MB
      </p>
    </>
  );
}
