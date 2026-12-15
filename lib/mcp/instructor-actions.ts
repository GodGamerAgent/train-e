"use server";

import { createHash, randomBytes } from "node:crypto";
import { currentPrincipal } from "@/lib/access/server";

export async function configureInstructorTools(
  _previous: { message: string; token?: string },
  form: FormData,
): Promise<{ message: string; token?: string }> {
  const principal = await currentPrincipal(true);
  if (!principal?.roles.includes("instructor")) return { message: "Instructor access required." };
  const intent = form.get("intent");
  if (intent !== "generate" && intent !== "revoke") return { message: "Choose a token action." };
  const token = intent === "generate" ? `train_e_${randomBytes(32).toString("hex")}` : null;
  const { error } = await principal.client.rpc("configure_instructor_tools", {
    p_digest: token ? createHash("sha256").update(token).digest("hex") : null,
  });
  if (error) return { message: "Could not update the connection." };
  return token
    ? { message: "Token expires in 30 days. Copy it now.", token }
    : { message: "Connection revoked." };
}
