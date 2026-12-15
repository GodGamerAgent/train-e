"use client";

import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { Button, Dialog, Status, TextField } from "../../../components/ui";

export function ComponentDemos() {
  const [buttonMessage, setButtonMessage] = useState("");
  const [emailError, setEmailError] = useState("");
  const [emailResult, setEmailResult] = useState("");
  const [savedLabel, setSavedLabel] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const emailField = useRef<HTMLInputElement>(null);

  function checkEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const field = emailField.current;
    if (!field) return;

    const error = field.validity.valueMissing
      ? "Enter an email address."
      : "Enter an email address in the format student@example.org.";
    setEmailError(field.validity.valid ? "" : error);
    setEmailResult(field.validity.valid ? "Email format looks good." : "");
    if (!field.validity.valid) field.focus();
  }

  function saveLabel(event: FormEvent<HTMLFormElement>) {
    const label = new FormData(event.currentTarget).get("label");
    if (typeof label === "string") setSavedLabel(label.trim());
  }

  return (
    <div className="component-grid">
      <section className="panel" aria-labelledby="buttons-title">
        <h2 id="buttons-title">Buttons</h2>
        <p>Primary, secondary, and disabled actions.</p>
        <div className="button-row">
          <Button onClick={() => setButtonMessage("Primary action selected.")}>
            Primary <span aria-hidden="true">→</span>
          </Button>
          <Button
            variant="secondary"
            onClick={() => setButtonMessage("Secondary action selected.")}
          >
            Secondary
          </Button>
          <Button disabled>Disabled</Button>
        </div>
        <p className="demo-feedback" role="status">
          {buttonMessage}
        </p>
      </section>

      <section className="panel" aria-labelledby="fields-title">
        <h2 id="fields-title">Form fields</h2>
        <p>Labels, guidance, and inline validation.</p>
        <form className="example-form" onSubmit={checkEmail} noValidate>
          <div className="form-controls">
            <TextField
              ref={emailField}
              label="Email address"
              type="email"
              name="email"
              placeholder="student@example.org"
              autoComplete="off"
              required
              error={emailError}
              onChange={() => {
                setEmailError("");
                setEmailResult("");
              }}
            />
            <Button variant="secondary" type="submit">
              Check email
            </Button>
          </div>
          <p className="demo-feedback success-text" role="status">
            {emailResult}
          </p>
        </form>
      </section>

      <section className="panel" aria-labelledby="status-title">
        <h2 id="status-title">Status indicators</h2>
        <p>Course and activity states stay readable at a glance.</p>
        <ul className="status-list">
          <li>
            <Status tone="success">Complete</Status>
          </li>
          <li>
            <Status tone="pending">Pending</Status>
          </li>
          <li>
            <Status tone="locked">Locked</Status>
          </li>
          <li>
            <Status tone="error">Needs changes</Status>
          </li>
        </ul>
      </section>

      <section className="panel" aria-labelledby="dialog-title">
        <h2 id="dialog-title">Dialogs</h2>
        <p>Preview a focused form with save and cancel actions.</p>
        <div className="button-row">
          <Button variant="secondary" onClick={() => dialog.current?.showModal()}>
            Open dialog <span aria-hidden="true">↗</span>
          </Button>
        </div>
        <p className="demo-feedback success-text" role="status">
          {savedLabel && (
            <>
              Saved label: <strong>{savedLabel}</strong>
            </>
          )}
        </p>
        <Dialog
          ref={dialog}
          title="Edit preview label"
          description="The label applies to this page until you refresh."
        >
          <form method="dialog" onSubmit={saveLabel}>
            <TextField
              label="Preview label"
              name="label"
              maxLength={80}
              pattern={/.*\S.*/.source}
              hint="Use 1–80 characters."
              required
            />
            <div className="dialog-actions">
              <Button variant="quiet" onClick={() => dialog.current?.close()}>
                Cancel
              </Button>
              <Button type="submit">Save label</Button>
            </div>
          </form>
        </Dialog>
      </section>
    </div>
  );
}
