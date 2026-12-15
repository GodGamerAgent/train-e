export const minimumPasswordLength = 12;
export const maximumPasswordBytes = 72;

export type PasswordLink = "invite" | "recovery";
export const passwordPaths: Record<PasswordLink, string> = {
  invite: "/auth/set-password",
  recovery: "/auth/reset-password",
};

export type FormResult = {
  kind: "idle" | "error" | "success" | "invalid-link";
  message?: string;
  fields?: Partial<
    Record<
      "email" | "password" | "confirmation" | "title" | "role" | "operation" | "course" | "scope",
      string
    >
  >;
};

export const initialFormResult: FormResult = { kind: "idle" };

export function formValue(data: FormData, name: string) {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
}

export function validEmail(email: string) {
  const [local, domain, extra] = email.split("@");
  if (email.length > 254 || !local || !domain || extra !== undefined || local.length > 64) {
    return false;
  }
  if (!/^[a-z0-9.!#$%&'*+/=?^_{|}~-]+$/i.test(local) || /^(?:\.)|\.\.|\.$/.test(local)) {
    return false;
  }
  const labels = domain.split(".");
  return (
    labels.length > 1 &&
    labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  );
}

export function emailError(value: string) {
  const email = value.trim();
  if (!email) return "Enter your email address.";
  if (!validEmail(email)) return "Enter an email address like student@example.org.";
}

export function signInPasswordError(password: string) {
  if (!password) return "Enter your password.";
  if (new TextEncoder().encode(password).length > maximumPasswordBytes) {
    return "Enter a password no longer than 72 bytes.";
  }
}

export function validTokenHash(value: string) {
  return /^[A-Za-z0-9_-]{28,160}$/.test(value);
}

export function passwordChecks(password: string, confirmation?: string) {
  const checks = [
    {
      label: "At least 12 characters",
      met: Array.from(password).length >= minimumPasswordLength,
      error: "Use at least 12 characters.",
    },
    {
      label: "At most 72 bytes",
      met: new TextEncoder().encode(password).length <= maximumPasswordBytes,
      error: "Use a password no longer than 72 bytes.",
    },
    {
      label: "Uppercase and lowercase letters",
      met: /\p{Lu}/u.test(password) && /\p{Ll}/u.test(password),
      error: "Include uppercase and lowercase letters.",
    },
    {
      label: "A number or symbol",
      met: /[\p{N}\p{P}\p{S}]/u.test(password),
      error: "Include a number or symbol.",
    },
    {
      label: "No spaces or | characters",
      met: !/[\s|\p{C}]/u.test(password),
      error: "Remove spaces, control characters, and | characters.",
    },
  ];
  if (confirmation !== undefined)
    checks.push({
      label: "Passwords match",
      met: Boolean(password) && password === confirmation,
      error: "Enter the same password in both fields.",
    });
  return checks;
}

export function newPasswordErrors(password: string, confirmation: string) {
  const checks = passwordChecks(password);
  return {
    password: password ? checks.find(({ met }) => !met)?.error : "Enter a new password.",
    confirmation: confirmation
      ? password === confirmation
        ? undefined
        : "Enter the same password in both fields."
      : "Confirm your new password.",
  };
}
