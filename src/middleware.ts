import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";

const secret = new TextEncoder().encode(process.env.JWT_SECRET);

function getHomeByRole(role?: string) {
  if (role === "ADMIN") return "/admin";
  if (role === "COACH") return "/coach";
  if (role === "RECEPTIONIST") return "/reception";
  return "/dashboard";
}

export async function middleware(req: NextRequest) {
  const token = req.cookies.get("session")?.value;
  let isAuth = false;
  let role: string | undefined;

  if (token) {
    try {
      const { payload } = await jwtVerify(token, secret);
      isAuth = true;
      role = typeof payload.role === "string" ? payload.role : undefined;
    } catch {
      isAuth = false;
    }
  }

  const { pathname } = req.nextUrl;
  const isAuthPage = pathname === "/login" || pathname === "/register";

  const isPrivateRoute =
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/coach") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/reception") ||
    pathname.startsWith("/changer-mot-de-passe") ||
    pathname.startsWith("/recu");

  // Non connecté sur route privée -> /login
  if (isPrivateRoute && !isAuth) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  // Déjà connecté sur /login ou /register -> Espace correspondant à son rôle
  if (isAuthPage && isAuth) {
    return NextResponse.redirect(new URL(getHomeByRole(role), req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/coach/:path*",
    "/admin/:path*",
    "/reception/:path*",
    "/changer-mot-de-passe",
    "/recu/:path*",
    "/login",
    "/register",
  ],
};