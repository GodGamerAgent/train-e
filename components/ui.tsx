"use client";

import { useId } from "react";
import type { ComponentPropsWithRef, ReactNode } from "react";

type ButtonProps = ComponentPropsWithRef<"button"> & {
  variant?: "primary" | "secondary" | "quiet";
};

export function Button({
  variant = "primary",
  type = "button",
  className = "",
  ...props
}: ButtonProps) {
  return <button type={type} className={`button button-${variant} ${className}`} {...props} />;
}

type TextFieldProps = Omit<ComponentPropsWithRef<"input">, "className"> & {
  label: string;
  hint?: string;
  hintTone?: "success";
  error?: string;
  control?: ReactNode;
};

export function TextField({
  label,
  hint,
  hintTone,
  error,
  control,
  id,
  "aria-describedby": describedBy,
  ...props
}: TextFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;
  const description = [describedBy, hint && hintId, error && errorId].filter(Boolean).join(" ");

  return (
    <div className="field">
      <label htmlFor={fieldId}>{label}</label>
      <div className={control ? "field-control field-with-control" : "field-control"}>
        <input
          {...props}
          id={fieldId}
          className="input"
          aria-invalid={error ? true : props["aria-invalid"]}
          aria-describedby={description || undefined}
        />
        {control}
      </div>
      {hint && (
        <small className={hintTone === "success" ? "field-success" : undefined} id={hintId}>
          {hint}
        </small>
      )}
      {error && (
        <small className="field-error" id={errorId}>
          {error}
        </small>
      )}
    </div>
  );
}

const statusIcons = { success: "✓", pending: "◷", locked: "–", error: "!" };

export function Status({
  tone,
  icon,
  children,
}: {
  tone: keyof typeof statusIcons;
  icon?: string;
  children: ReactNode;
}) {
  return (
    <span className={`status status-${tone}`}>
      <span className="status-icon" aria-hidden="true">
        {icon ?? statusIcons[tone]}
      </span>
      {children}
    </span>
  );
}

type DialogProps = Omit<
  ComponentPropsWithRef<"dialog">,
  "title" | "className" | "aria-labelledby" | "aria-describedby"
> & {
  title: string;
  description?: string;
};

export function Dialog({ title, description, children, ...props }: DialogProps) {
  const titleId = useId();
  const descriptionId = useId();

  return (
    <dialog
      {...props}
      className="dialog"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
    >
      <h2 id={titleId}>{title}</h2>
      {description && <p id={descriptionId}>{description}</p>}
      {children}
    </dialog>
  );
}
