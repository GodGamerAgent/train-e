"use client";

import { type ReactNode, useActionState, useEffect, useId, useRef, useState } from "react";
import { changeCourseAccess, changeRole, inviteMember } from "@/lib/access/actions";
import { roles } from "@/lib/access/forms";
import { type FormResult, initialFormResult } from "@/lib/auth/forms";
import { EmailEntry, FormFeedback, SubmitButton } from "./auth-forms";
import { Button, Dialog } from "./ui";

type Option = { value: string; label: string };
type Course = { slug: string; title: string };
type Mutation = (previous: FormResult, form: FormData) => Promise<FormResult>;
type AccessEntry = { email: string; slug: string; title: string; scope: "student" | "instructor" };

function SelectField({
  name,
  label,
  options,
  error,
}: {
  name: string;
  label: string;
  options: Option[];
  error?: string;
}) {
  const id = useId();
  const [value, setValue] = useState("");
  const showError = !value && Boolean(error);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select
        className="input"
        id={id}
        name={name}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        aria-invalid={showError || undefined}
        aria-describedby={showError ? `${id}-error` : undefined}
        required
      >
        <option value="" disabled>
          Choose {label.toLowerCase()}
        </option>
        {options.map(({ value, label }) => (
          <option value={value} key={value}>
            {label}
          </option>
        ))}
      </select>
      {showError && (
        <small className="field-error" id={`${id}-error`}>
          {error}
        </small>
      )}
    </div>
  );
}

function MemberEmail({ label, error }: { label: string; error?: string }) {
  const [email, setEmail] = useState("");
  return (
    <EmailEntry
      label={label}
      autoComplete="email"
      value={email}
      error={error}
      onChange={(event) => setEmail(event.target.value)}
    />
  );
}

function AdminDialog({
  label,
  title,
  description,
  action,
  submit,
  secondary,
  children,
}: {
  label: string;
  title: string;
  description?: string;
  action: Mutation;
  submit: string;
  secondary?: boolean;
  children: (result: FormResult) => ReactNode;
}) {
  const [result, dispatch] = useActionState(action, initialFormResult);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (result.kind === "success") dialog.current?.close();
  }, [result]);

  return (
    <div className="admin-action">
      <Button
        variant={secondary ? "secondary" : "primary"}
        onClick={() => dialog.current?.showModal()}
      >
        {label}
      </Button>
      <Dialog ref={dialog} title={title} description={description}>
        <form className="portal-form" aria-label={title} action={dispatch} noValidate>
          {result.kind === "error" && <FormFeedback result={result} />}
          {children(result)}
          <div className="dialog-actions">
            <Button variant="secondary" onClick={() => dialog.current?.close()}>
              Cancel
            </Button>
            <SubmitButton label={submit} pendingLabel="Saving…" />
          </div>
        </form>
      </Dialog>
      {result.kind === "success" && (
        <span className="admin-action-result" role="status">
          {result.message}
        </span>
      )}
    </div>
  );
}

export function InviteMemberDialog() {
  return (
    <AdminDialog
      label="Invite member"
      title="Invite a member"
      action={inviteMember}
      submit="Send invitation"
    >
      {(result) => <MemberEmail label="College email" error={result.fields?.email} />}
    </AdminDialog>
  );
}

export function ManageRoleDialog() {
  return (
    <AdminDialog
      label="Manage roles"
      title="Manage roles"
      action={changeRole}
      submit="Save role"
      secondary
    >
      {(result) => (
        <>
          <MemberEmail label="Member email" error={result.fields?.email} />
          <SelectField
            name="role"
            label="Role"
            error={result.fields?.role}
            options={Object.entries(roles).map(([value, label]) => ({ value, label }))}
          />
          <SelectField
            name="operation"
            label="Action"
            error={result.fields?.operation}
            options={[
              { value: "grant", label: "Grant role" },
              { value: "remove", label: "Remove role" },
            ]}
          />
        </>
      )}
    </AdminDialog>
  );
}

export function AddAccessDialog({ courses }: { courses: Course[] }) {
  return (
    <AdminDialog
      label="Add access"
      title="Add course access"
      description="The member needs the matching role first."
      action={changeCourseAccess}
      submit="Add access"
    >
      {(result) => (
        <>
          <input name="operation" type="hidden" value="grant" />
          <MemberEmail label="Member email" error={result.fields?.email} />
          <SelectField
            name="course"
            label="Course"
            error={result.fields?.course}
            options={courses.map(({ slug, title }) => ({ value: slug, label: title }))}
          />
          <SelectField
            name="scope"
            label="Access type"
            error={result.fields?.scope}
            options={[
              { value: "student", label: "Student enrollment" },
              { value: "instructor", label: "Instructor assignment" },
            ]}
          />
        </>
      )}
    </AdminDialog>
  );
}

export function RemoveAccessDialog({ entry }: { entry: AccessEntry }) {
  return (
    <AdminDialog
      label="Remove"
      title="Remove course access"
      description={`Remove ${entry.email} from ${entry.title} as ${entry.scope === "student" ? "a student" : "an instructor"}?`}
      action={changeCourseAccess}
      submit="Remove access"
      secondary
    >
      {() => (
        <>
          <input name="operation" type="hidden" value="remove" />
          <input name="email" type="hidden" value={entry.email} />
          <input name="course" type="hidden" value={entry.slug} />
          <input name="scope" type="hidden" value={entry.scope} />
        </>
      )}
    </AdminDialog>
  );
}
