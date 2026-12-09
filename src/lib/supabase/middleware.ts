import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicSupabaseConfig } from "./config";

export type SessionCheck = {
  response: NextResponse;
  userId: string | null;
};

/**
 * Refreshes the session cookies and checks the access token once.
 *
 * The project signs tokens with an asymmetric key, so `getClaims()` verifies
 * the JWT locally from the cached public keys. A route request therefore does
 * not wait on the auth server.
 */
export async function updateSession(
  request: NextRequest,
): Promise<SessionCheck> {
  let supabaseResponse = NextResponse.next({ request });
  const { url, publishableKey } = getPublicSupabaseConfig();

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options?: object }[]) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        supabaseResponse = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          supabaseResponse.cookies.set(name, value, options);
        }
      },
    },
  });

  let userId: string | null = null;
  try {
    const { data } = await supabase.auth.getClaims();
    userId = (data?.claims?.sub as string | undefined) ?? null;
  } catch {
    // A token that cannot be checked means "not signed in". Send the owner to
    // the login page instead of failing the whole request.
    userId = null;
  }

  return { response: supabaseResponse, userId };
}
