import { logout } from "@/lib/auth";
import { handlePublic } from "@/lib/api";

export async function POST() {
  return handlePublic(async () => {
    await logout();
    return { ok: true };
  });
}
