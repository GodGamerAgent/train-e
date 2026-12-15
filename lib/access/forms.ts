import type { Database } from "./database.types";

export type Role = Database["public"]["Enums"]["train_e_role"];
export const roles = {
  student: "Student",
  instructor: "Instructor",
  interviewer: "Interviewer",
  admin: "Admin",
} as const satisfies Record<Role, string>;

export function isRole(value: string): value is Role {
  return Object.hasOwn(roles, value);
}

export function isCourseSlug(value: string) {
  return value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}
