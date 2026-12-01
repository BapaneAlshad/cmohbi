import { NextResponse } from "next/server";
import { createRumaSalesProxy, rumaSalesResponseHeaders } from "@/lib/ruma-sales-proxy";
import { resolveLiveWorkspace, WorkspaceAccessError } from "@/lib/live-workspace";
import { requireSupabaseSession } from "@/lib/supabase/server";
import { SessionAccessError } from "@/lib/supabase/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const proxy = createRumaSalesProxy({
  baseUrl: process.env.RUMA_SALES_API_BASE_URL,
  token: process.env.RUMA_SALES_API_TOKEN,
  async getUser(request) {
    const { client, user } = await requireSupabaseSession(request);
    await resolveLiveWorkspace(client, user.id);
    return user;
  },
});

export async function GET(request: Request) {
  try {
    return await proxy(request);
  } catch (error) {
    const known = error instanceof SessionAccessError || error instanceof WorkspaceAccessError;
    const status = known ? error.status : 503;
    const code = status === 401 ? "login_required" : status === 403 ? "forbidden" : "workspace_unavailable";
    const message = known ? error.message : "Koneksi workspace gagal diperiksa. Coba lagi.";
    return NextResponse.json({ error: { code, message } }, { status, headers: rumaSalesResponseHeaders });
  }
}
