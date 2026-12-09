import { type NextRequest, NextResponse } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

const PROTECTED = [
  "/today",
  "/board",
  "/goals",
  "/money",
  "/review",
  "/export",
  "/settings",
];

export async function middleware(request: NextRequest) {
  const { response, userId } = await updateSession(request);

  const isProtected = PROTECTED.some(
    (p) =>
      request.nextUrl.pathname === p ||
      request.nextUrl.pathname.startsWith(`${p}/`),
  );

  if (!isProtected) {
    return response;
  }

  if (!userId) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(login);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
