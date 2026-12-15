"use client";

import { Button } from "@/components/ui";

export default function PortalError({ reset }: { reset: () => void }) {
  return (
    <section className="panel portal-narrow">
      <h1>This workspace is temporarily unavailable</h1>
      <p>Train-e could not load the requested information.</p>
      <div className="button-row">
        <Button onClick={reset}>Try again</Button>
      </div>
    </section>
  );
}
