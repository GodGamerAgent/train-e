import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../lib/access/database.types";
import type { Outline } from "../lib/courses/outline";

const fixturePassword = "TrainE-Fixture24!";
const origin = "http://localhost:3000";

async function signIn(page: Page, email: string, home: "account" | "courses") {
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(fixturePassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(`${origin}/${home}`);
}

async function grantRole(page: Page, email: string, role: string) {
  await page.getByRole("button", { name: "Manage roles", exact: true }).click();
  const form = page.getByRole("form", { name: "Manage roles" });
  await form.getByLabel("Member email").fill(email);
  await form.getByLabel("Role", { exact: true }).selectOption(role);
  await form.getByLabel("Action").selectOption("grant");
  await form.getByRole("button", { name: "Save role" }).click();
  await expect(page.getByRole("status").filter({ hasText: "role granted" })).toContainText(
    `granted to ${email}`,
  );
  await expect(form).toBeHidden();
}

async function addAccess(
  page: Page,
  values: {
    email: string;
    slug: string;
    role: "student" | "instructor";
  },
) {
  const dialog = page.getByRole("dialog", { name: "Add course access" });
  if (!(await dialog.isVisible()))
    await page.getByRole("button", { name: "Add access", exact: true }).click();
  const form = dialog.getByRole("form");
  await form.getByLabel("Member email").fill(values.email);
  await form.getByLabel("Course", { exact: true }).selectOption(values.slug);
  await form.getByLabel("Access type").selectOption(values.role);
  await form.getByRole("button", { name: "Add access", exact: true }).click();
}

async function removeAccess(page: Page, email: string) {
  const row = page
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name: email, exact: true }) });
  await row.getByRole("button", { name: "Remove", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Remove course access" })
    .getByRole("button", { name: "Remove access" })
    .click();
  await expect(row).toHaveCount(0);
}

test("access checks and versioned publishing protect each enrollment", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (
    !url ||
    !key ||
    !secret ||
    !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)
  ) {
    throw new Error("Configure local Supabase in .env.local before running the access suite.");
  }
  const namespace = randomUUID().slice(0, 8);
  const email = (name: string) => `access-${name}-${namespace}@example.org`;
  const slug = `full-stack-development-${namespace}`;
  const coursePath = `/courses/${slug}`;
  const draftPath = `/instructor/courses/${slug}`;
  const options = {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  };
  const service = createClient<Database>(url, secret, options);
  execFileSync(process.execPath, ["scripts/seed-access.mjs", namespace], {
    stdio: "pipe",
    timeout: 20_000,
  });
  const { data: course } = await service.from("courses").select("id").eq("slug", slug).single();
  if (!course) throw new Error("The local seed did not create a test course.");
  const accounts = ["admin", "student-a", "student-b", "instructor-a", "instructor-b", "invitee"];
  const contexts: BrowserContext[] = [];

  try {
    const openAs = async (name: string) => {
      const context = await browser.newContext({ baseURL: origin });
      contexts.push(context);
      const memberPage = await context.newPage();
      await signIn(memberPage, email(name), "courses");
      return memberPage;
    };
    await signIn(page, email("admin"), "account");
    await page.getByRole("link", { name: "Administration" }).click();
    await page.getByRole("button", { name: "Invite member" }).click();
    const invite = page.getByRole("form", { name: "Invite a member" });
    await invite.getByLabel("College email").fill(email("invitee"));
    await invite.getByRole("button", { name: "Send invitation" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Invitation sent" })).toHaveText(
      `Invitation sent to ${email("invitee")}.`,
    );
    const mailbox = new URL("http://127.0.0.1:54324/api/v1/search");
    mailbox.searchParams.set("query", `to:${email("invitee")}`);
    await expect
      .poll(async () => {
        const response = await fetch(mailbox);
        const { messages } = (await response.json()) as {
          messages?: { Subject: string }[];
        };
        return messages?.some(({ Subject }) => Subject === "Set up your Train-e account") ?? false;
      })
      .toBe(true);
    await grantRole(page, email("student-a"), "interviewer");
    await grantRole(page, email("instructor-a"), "student");
    await grantRole(page, email("admin"), "student");
    await page.getByRole("link", { name: "Course access" }).click();
    await page.getByRole("button", { name: "Add access", exact: true }).click();
    const access = page.getByRole("form", { name: "Add course access" });
    await access.getByRole("button", { name: "Add access", exact: true }).click();
    await expect(access.getByLabel("Member email")).toHaveAccessibleDescription(
      "Enter your email address.",
    );
    await expect(access.getByLabel("Course", { exact: true })).toHaveAccessibleDescription(
      "Choose a course.",
    );
    await addAccess(page, { email: email("invitee"), slug, role: "student" });
    await expect(access.getByRole("alert")).toContainText("Student role first.");
    await addAccess(page, { email: email("student-a"), slug, role: "student" });
    await expect(page.getByRole("status")).toHaveText(
      `Enrollment added for ${email("student-a")}.`,
    );
    await expect(
      page
        .getByRole("region", { name: "Access records" })
        .getByText(email("student-a"), { exact: true }),
    ).toBeVisible();

    const studentA = await openAs("student-a");
    await expect(studentA.getByRole("heading", { name: "My courses" })).toBeVisible();
    await studentA.goto("/account");
    await expect(studentA.locator(".account-details")).toContainText("Interviewer");
    await expect(studentA.locator(".account-details")).toContainText("Student");
    await studentA.getByRole("link", { name: "My courses" }).click();
    await studentA.getByRole("link", { name: "Full Stack Development" }).click();
    await expect(studentA.getByRole("heading", { name: "Enrolled" })).toBeVisible();
    expect((await studentA.goto("/admin/users"))?.status()).toBe(404);
    expect((await studentA.goto("/admin/access"))?.status()).toBe(404);

    const studentB = await openAs("student-b");
    expect((await studentB.goto(coursePath))?.status()).toBe(404);
    await studentB.goto("/courses");
    await expect(studentB.getByText("You aren’t enrolled in any courses yet.")).toBeVisible();

    const studentApi = createClient<Database>(url, key, options);
    const studentAuth = await studentApi.auth.signInWithPassword({
      email: email("student-a"),
      password: fixturePassword,
    });
    if (!studentAuth.data.user) throw new Error("Could not open scoped student API session.");
    const studentId = studentAuth.data.user.id;
    const [roleWrite, accessWrite, draftRead, memberRead] = await Promise.all([
      studentApi.from("member_roles").insert({ member_id: studentId, role: "admin" }),
      studentApi.from("enrollments").insert({ student_id: studentId, course_id: course.id }),
      studentApi.from("course_drafts").select("working_title").eq("course_id", course.id),
      studentApi.from("members").select("email"),
    ]);
    expect(roleWrite.error?.code).toBe("42501");
    expect(accessWrite.error?.code).toBe("42501");
    expect(draftRead.data).toEqual([]);
    expect(memberRead.data).toEqual([{ email: email("student-a") }]);

    const instructorA = await openAs("instructor-a");
    await expect(instructorA.getByRole("heading", { name: "My courses" })).toBeVisible();
    await instructorA.getByRole("link", { name: "Full Stack Development" }).click();
    await expect(instructorA).toHaveURL(`${origin}${coursePath}`);
    await instructorA.getByRole("button", { name: "Edit course" }).click();
    await expect(instructorA).toHaveURL(`${origin}${coursePath}`);
    const workingTitle = "Instructor-only working title";
    await instructorA
      .getByRole("textbox", { name: "Working title", exact: true })
      .fill(workingTitle);
    await expect(instructorA.getByRole("heading", { name: workingTitle, level: 1 })).toBeVisible();
    await instructorA.setViewportSize({ width: 375, height: 667 });
    await instructorA.getByRole("button", { name: "View course" }).click();
    await expect(
      instructorA.getByRole("heading", { name: "Full Stack Development" }),
    ).toBeVisible();
    await expect(
      instructorA.getByRole("textbox", { name: "Working title", exact: true }),
    ).toHaveCount(0);
    await instructorA.getByRole("button", { name: "Edit course" }).click();
    await expect(
      instructorA.getByRole("textbox", { name: "Working title", exact: true }),
    ).toHaveValue(workingTitle);
    await instructorA.getByRole("button", { name: "Save draft" }).click();
    await expect(instructorA.getByRole("status")).toHaveText("Draft saved.");
    await instructorA.setViewportSize({ width: 1280, height: 720 });
    await instructorA.reload();
    await instructorA.getByRole("button", { name: "Edit course" }).click();
    await expect(
      instructorA.getByRole("textbox", { name: "Working title", exact: true }),
    ).toHaveValue(workingTitle);
    await studentA.goto(coursePath);
    await expect(studentA.getByRole("heading", { name: "Full Stack Development" })).toBeVisible();
    await expect(studentA.getByText(workingTitle)).toHaveCount(0);
    await expect(studentA.getByRole("button", { name: "Edit course" })).toHaveCount(0);
    expect((await studentA.goto(`${coursePath}?edit=1`))?.status()).toBe(404);
    expect((await instructorA.goto(coursePath))?.status()).toBe(200);
    await expect(instructorA.getByRole("button", { name: "Edit course" })).toBeVisible();

    const instructorB = await openAs("instructor-b");
    expect((await instructorB.goto(draftPath))?.status()).toBe(404);
    await addAccess(page, {
      email: email("instructor-b"),
      slug,
      role: "instructor",
    });
    await expect(page.getByRole("status")).toHaveText(
      `Instructor assignment added for ${email("instructor-b")}.`,
    );
    await instructorB.goto(draftPath);
    await expect(
      instructorB.getByRole("textbox", { name: "Working title", exact: true }),
    ).toHaveValue(workingTitle);
    await removeAccess(page, email("instructor-b"));
    await instructorB
      .getByRole("textbox", { name: "Working title", exact: true })
      .fill("Unassigned edit");
    await instructorB.getByRole("button", { name: "Save draft" }).click();
    await expect(instructorB.getByRole("main").getByRole("alert")).toHaveText(
      "You don’t have permission to make this change.",
    );
    const { data: saved } = await service
      .from("course_drafts")
      .select("working_title")
      .eq("course_id", course.id)
      .single();
    expect(saved?.working_title).toBe(workingTitle);

    await instructorA.goto(`${draftPath}/preview`);
    await expect(instructorA).toHaveURL(`${origin}${coursePath}?edit=1`);
    await expect(instructorA.getByRole("heading", { name: "Web foundations" })).toBeVisible();
    await expect(
      instructorA.getByRole("heading", { name: "Full stack applications" }),
    ).toBeVisible();
    expect((await studentA.goto(`${draftPath}/preview`))?.status()).toBe(404);
    await instructorA.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(
      instructorA.getByRole("status").filter({ hasText: "Version 1 published." }),
    ).toBeVisible();
    await instructorA.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(
      instructorA.getByRole("status").filter({ hasText: "Version 1 published." }),
    ).toBeVisible();
    await instructorA.getByRole("button", { name: "View course" }).click();
    await expect(instructorA.getByText("Published version 1")).toBeVisible();
    await instructorA.getByRole("button", { name: "Edit course" }).click();
    await expect
      .poll(async () => {
        const { data } = await service
          .from("course_versions")
          .select("number")
          .eq("course_id", course.id);
        return data;
      })
      .toEqual([{ number: 1 }]);
    const teacherView = await instructorA.context().newPage();
    await teacherView.goto("/courses");
    await teacherView.getByRole("link", { name: workingTitle }).click();
    await expect(teacherView).toHaveURL(`${origin}${coursePath}`);
    await expect(teacherView.getByRole("heading", { name: workingTitle })).toBeVisible();
    await expect(teacherView.getByText("Published version 1")).toBeVisible();
    await teacherView.getByRole("link", { name: "Open level" }).click();
    await expect(
      teacherView.getByRole("navigation", { name: "Course outline" }).getByRole("button", { name: /HTML structure walkthrough/ }),
    ).toBeVisible();
    await teacherView.close();

    await studentA.goto(coursePath);
    await expect(studentA.getByRole("heading", { name: workingTitle })).toBeVisible();
    await expect(studentA.getByText("Published version 1")).toBeVisible();
    const route = studentA.getByRole("region", { name: "Course route" });
    await expect(route.getByRole("button", { name: /HTML structure walkthrough/ })).toHaveAttribute("aria-current", "step");
    await expect(route.getByText("Finish “Build a first page” to unlock this level.").first()).toBeVisible();
    await studentA.getByRole("link", { name: "Open level" }).click();
    await expect(studentA.getByRole("heading", { name: "Build a first page" })).toBeVisible();
    await expect(
      studentA.getByRole("button", { name: /HTML structure walkthrough/ }),
    ).toBeVisible();
    const { data: firstSnapshot } = await service
      .from("course_versions")
      .select("outline")
      .eq("course_id", course.id)
      .eq("number", 1)
      .single();
    if (!firstSnapshot) throw new Error("Version 1 snapshot is missing");
    const lockedId = (firstSnapshot.outline as Outline)[0].levels[1].id;
    expect((await studentA.goto(`${coursePath}/levels/${lockedId}`))?.status()).toBe(404);
    const lockedApi = await studentApi.rpc("student_course", {
      p_course: course.id,
      p_level: lockedId,
    });
    expect(lockedApi.error).toBeNull();
    expect(lockedApi.data).toBeNull();
    expect(
      (await studentApi.from("course_versions").select("outline").eq("course_id", course.id)).data,
    ).toEqual([]);

    const staleEditor = await instructorA.context().newPage();
    await staleEditor.goto(draftPath);
    const sidebar = instructorA.getByRole("navigation", { name: "Course outline" });
    await sidebar.getByRole("button", { name: "Add level" }).first().click();
    await instructorA.getByLabel("Level title").fill("New version level");
    await expect(
      sidebar.getByRole("button", { name: "New version level", exact: true }),
    ).toBeVisible();
    await instructorA
      .getByRole("region", { name: "Level details" })
      .getByRole("button", { name: "Add lesson" })
      .click();
    await instructorA.getByLabel("Lesson title").fill("Inline activity title");
    await instructorA.getByRole("checkbox", { name: "Required" }).uncheck();
    await instructorA.getByRole("button", { name: "Save draft" }).click();
    await expect(instructorA.getByRole("status").filter({ hasText: "Draft saved." })).toBeVisible();
    await staleEditor
      .getByRole("textbox", { name: "Working title", exact: true })
      .fill("Unsaved conflicting draft");
    await staleEditor.getByRole("button", { name: "Save draft" }).click();
    await expect(staleEditor.getByRole("main").getByRole("alert")).toContainText(
      "This draft changed elsewhere.",
    );
    await expect(
      staleEditor.getByRole("textbox", { name: "Working title", exact: true }),
    ).toHaveValue("Unsaved conflicting draft");
    await staleEditor.close();
    await studentA.goto(coursePath);
    await expect(studentA.getByText("New version level")).toHaveCount(0);
    await instructorA.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(
      instructorA.getByRole("status").filter({ hasText: "Version 2 published." }),
    ).toBeVisible();
    const { data: secondSnapshot } = await service
      .from("course_versions")
      .select("outline")
      .eq("course_id", course.id)
      .eq("number", 2)
      .single();
    expect((secondSnapshot?.outline as Outline | undefined)?.[0].levels[2].activities).toEqual([
      expect.objectContaining({ title: "Inline activity title", required: false }),
    ]);
    await studentA.reload();
    await expect(studentA.getByText("Published version 1")).toBeVisible();
    await expect(studentA.getByText("New version level")).toHaveCount(0);
    await addAccess(page, { email: email("student-b"), slug, role: "student" });
    await expect(page.getByRole("status")).toHaveText(
      `Enrollment added for ${email("student-b")}.`,
    );
    await studentB.goto(coursePath);
    await expect(studentB.getByText("Published version 2")).toBeVisible();
    await expect(
      studentB.getByRole("region", { name: "Course route" }).getByRole("button", { name: /^New version level/ }),
    ).toBeVisible();
    await removeAccess(page, email("student-a"));
    expect((await studentA.goto(coursePath))?.status()).toBe(404);

    for (const viewport of [
      { width: 320, height: 568 },
      { width: 375, height: 667 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
      { width: 667, height: 375 },
    ]) {
      await page.setViewportSize(viewport);
      await studentB.setViewportSize(viewport);
      await instructorA.setViewportSize(viewport);
      for (const view of [studentB, instructorA]) {
        await expect
          .poll(() => view.evaluate(() => document.documentElement.scrollWidth))
          .toBe(viewport.width);
        await expect(view.locator(".button:visible").first()).toHaveCSS("white-space", "nowrap");
      }
      for (const route of ["/admin/users", "/admin/access"]) {
        await page.goto(route);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
          .toBe(viewport.width);
      }
      const opener = page.getByRole("button", {
        name: "Add access",
        exact: true,
      });
      await opener.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Add course access" });
      await expect(dialog.getByLabel("Member email")).toBeFocused();
      const bounds = await dialog.boundingBox();
      expect(bounds).not.toBeNull();
      if (!bounds) throw new Error("The access dialog has no bounds.");
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
    }

    await page.goto("/admin/users");
    await page.getByRole("button", { name: "Invite member" }).click();
    const { data: administrator } = await service
      .from("members")
      .select("id")
      .eq("email", email("admin"))
      .single();
    if (!administrator) throw new Error("Could not locate the test administrator.");
    const revoked = await service
      .from("member_roles")
      .delete()
      .eq("member_id", administrator.id)
      .eq("role", "admin");
    expect(revoked.error).toBeNull();
    await invite.getByLabel("College email").fill(email("denied"));
    await invite.getByRole("button", { name: "Send invitation" }).click();
    await expect(invite.getByRole("alert")).toHaveText(
      "You don’t have permission to make this change.",
    );
    const denied = await service.from("members").select("id").eq("email", email("denied"));
    expect(denied.data).toEqual([]);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    await service.from("courses").delete().eq("id", course.id);
    const { data: members } = await service
      .from("members")
      .select("id")
      .in("email", accounts.map(email));
    await Promise.all((members ?? []).map(({ id }) => service.auth.admin.deleteUser(id)));
  }
});
