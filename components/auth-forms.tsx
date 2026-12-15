"use client";

import Link from "next/link";
import {
  type ComponentProps,
  type FormEvent,
  useActionState,
  useId,
  useState,
  useSyncExternalStore,
} from "react";
import { useFormStatus } from "react-dom";
import { replacePassword, requestPasswordReset, signIn } from "../lib/auth/actions";
import {
  emailError,
  type FormResult,
  initialFormResult,
  maximumPasswordBytes,
  newPasswordErrors,
  passwordChecks,
  type PasswordLink,
  signInPasswordError,
  validTokenHash,
} from "../lib/auth/forms";
import { Button, TextField } from "./ui";

export function SubmitButton({
  label,
  pendingLabel,
  variant,
}: {
  label: string;
  pendingLabel: string;
  variant?: "primary" | "secondary";
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} disabled={pending}>
      {pending ? pendingLabel : label}
    </Button>
  );
}

export function FormFeedback({ result }: { result: FormResult }) {
  if (result.kind === "error") {
    if (result.message)
      return (
        <p className="auth-feedback auth-error" role="alert">
          {result.message}
        </p>
      );
    return (
      <span className="visually-hidden" role="alert">
        {Object.values(result.fields ?? {})
          .filter(Boolean)
          .join(" ")}
      </span>
    );
  }
  if (result.kind === "success")
    return (
      <p className="auth-feedback auth-success" role="status">
        {result.message}
      </p>
    );
  return null;
}

export function EmailEntry({
  value,
  error,
  showEmpty,
  ...props
}: Omit<ComponentProps<typeof TextField>, "value" | "type" | "hint"> & {
  value: string;
  showEmpty?: boolean;
}) {
  const [touched, setTouched] = useState(false);
  const issue = emailError(value);
  return (
    <TextField
      {...props}
      name="email"
      type="email"
      maxLength={254}
      required
      value={value}
      onBlur={() => setTouched(true)}
      error={(value || touched || showEmpty ? issue : undefined) ?? error}
      hint={!issue && !error ? "Email format looks good." : undefined}
      hintTone="success"
    />
  );
}

function focusInvalid(event: FormEvent<HTMLFormElement>, name: string) {
  event.preventDefault();
  const field = event.currentTarget.elements.namedItem(name);
  if (field instanceof HTMLInputElement) field.focus();
}

function PasswordEntry({
  value,
  comparison,
  ...props
}: Omit<ComponentProps<typeof TextField>, "value" | "type"> & {
  value: string;
  comparison?: string;
}) {
  const [visible, setVisible] = useState(false);
  const rulesId = useId();
  const checks = passwordChecks(value, comparison);
  const metCount = value ? checks.filter(({ met }) => met).length : 0;
  return (
    <div className="password-field">
      <TextField
        {...props}
        value={value}
        aria-details={rulesId}
        type={visible ? "text" : "password"}
        control={
          <Button
            className="password-toggle"
            variant="quiet"
            onClick={() => setVisible(!visible)}
            aria-label={`${visible ? "Hide" : "Show"} ${props.label.toLowerCase()}`}
          >
            <svg
              aria-hidden="true"
              className="password-eye"
              data-visible={visible}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path
                className="password-eye-outline"
                d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z"
              />
              <circle className="password-eye-pupil" cx="12" cy="12" r="2.6" />
              <path className="password-eye-slash" d="m4 4 16 16" pathLength="1" />
            </svg>
          </Button>
        }
      />
      <section className="password-rules" id={rulesId} aria-label={`${props.label} requirements`}>
        <p>Requirements</p>
        <ul>
          {checks.map(({ label, met }) => (
            <li className={value && met ? "password-rule-met" : undefined} key={label}>
              <span aria-hidden="true">{value && met ? "✓" : "○"}</span> {label}
              <span className="visually-hidden">{value && met ? " (met)" : " (not met)"}</span>
            </li>
          ))}
        </ul>
        <span className="visually-hidden" aria-live="polite">
          {metCount} of {checks.length} requirements met.
        </span>
      </section>
    </div>
  );
}

export function CredentialsForm({ mode }: { mode: "sign-in" | "forgot-password" }) {
  const signingIn = mode === "sign-in";
  const [result, action] = useActionState(
    signingIn ? signIn : requestPasswordReset,
    initialFormResult,
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);
  const emailIssue = emailError(email);
  const passwordIssue = signingIn ? signInPasswordError(password) : undefined;

  function checkFields(event: FormEvent<HTMLFormElement>) {
    setSubmitted(true);
    setPasswordTouched(true);
    if (emailIssue) focusInvalid(event, "email");
    else if (passwordIssue) focusInvalid(event, "password");
  }

  return (
    <form className="auth-form" action={action} noValidate onSubmit={checkFields}>
      <FormFeedback result={result} />
      <EmailEntry
        label="Email address"
        autoComplete={signingIn ? "username" : "email"}
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        showEmpty={submitted}
      />
      {signingIn && (
        <PasswordEntry
          label="Password"
          name="password"
          autoComplete="current-password"
          maxLength={maximumPasswordBytes}
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          onBlur={() => setPasswordTouched(true)}
          error={passwordTouched || password ? passwordIssue : undefined}
        />
      )}
      <SubmitButton
        label={signingIn ? "Sign in" : "Send reset link"}
        pendingLabel={signingIn ? "Signing in…" : "Sending link…"}
      />
    </form>
  );
}

function readToken() {
  return new URLSearchParams(window.location.hash.slice(1)).get("token_hash") ?? "";
}

function subscribeToHash(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

export function PasswordForm({ kind }: { kind: PasswordLink }) {
  const token = useSyncExternalStore(subscribeToHash, readToken, () => null);
  if (token === null) {
    return (
      <div className="auth-form">
        <p role="status">Checking link…</p>
        <noscript>Enable JavaScript to open your password link.</noscript>
      </div>
    );
  }
  if (!validTokenHash(token)) return <InvalidPasswordLink kind={kind} />;
  return <PasswordFields key={`${kind}:${token}`} kind={kind} token={token} />;
}

function InvalidPasswordLink({ kind }: { kind: PasswordLink }) {
  return (
    <div className="auth-form">
      <p className="auth-feedback auth-error" role="alert">
        This link is invalid, expired, or already used.
      </p>
      {kind === "invite" ? (
        <p>Contact your college administrator for a new invitation.</p>
      ) : (
        <Link className="text-link" href="/forgot-password">
          Request a new reset link
        </Link>
      )}
    </div>
  );
}

function PasswordFields({ kind, token }: { kind: PasswordLink; token: string }) {
  const [result, action] = useActionState(replacePassword.bind(null, kind), initialFormResult);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [confirmationTouched, setConfirmationTouched] = useState(false);
  const [submittedPassword, setSubmittedPassword] = useState("");
  const fields = newPasswordErrors(password, confirmation);

  function checkFields(event: FormEvent<HTMLFormElement>) {
    setPasswordTouched(true);
    setConfirmationTouched(true);
    if (fields.password) focusInvalid(event, "password");
    else if (fields.confirmation) focusInvalid(event, "confirmation");
    else setSubmittedPassword(password);
  }

  if (result.kind === "invalid-link") return <InvalidPasswordLink kind={kind} />;

  return (
    <form className="auth-form" action={action} noValidate onSubmit={checkFields}>
      <input type="hidden" name="token_hash" value={token} />
      <FormFeedback result={result} />
      <PasswordEntry
        label="New password"
        name="password"
        autoComplete="new-password"
        maxLength={maximumPasswordBytes}
        required
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        onBlur={() => setPasswordTouched(true)}
        error={
          (passwordTouched ? fields.password : undefined) ??
          (submittedPassword === password ? result.fields?.password : undefined)
        }
      />
      <PasswordEntry
        label="Confirm password"
        name="confirmation"
        autoComplete="new-password"
        maxLength={maximumPasswordBytes}
        required
        value={confirmation}
        comparison={password}
        onChange={(event) => setConfirmation(event.target.value)}
        onBlur={() => setConfirmationTouched(true)}
        error={confirmationTouched || confirmation ? fields.confirmation : undefined}
      />
      <SubmitButton label="Save password" pendingLabel="Saving password…" />
    </form>
  );
}
