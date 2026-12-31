import NextAuth from 'next-auth';
import { authConfig } from './auth.config';
import { OPERATOR_HOME, operatorMayOpen } from './lib/operator-access';

// Use Edge-safe config — no DB imports
const { auth } = NextAuth(authConfig);

export default auth((req) => {
  const isLoggedIn = !!req.auth;
  const { pathname } = req.nextUrl;
  const isPublic =
    pathname === '/login' ||
    // עם לוכסן: בלעדיו הכלל תפס גם את /api/authority-files
    pathname.startsWith('/api/auth/') ||
    // קריאת מכונה-למכונה מה-relay ברשת הרשות — ללא session משתמש; מאובטחת בטוקן סודי בתוך ה-route עצמו.
    pathname === '/api/mitar-sync/ingest' ||
    // קריאה בלבד מ-Google Sheets (google-sheets/master-sheet.gs) — מאובטחת בטוקן סודי בתוך ה-route.
    pathname === '/api/sheets/query';

  if (!isLoggedIn && !isPublic) {
    return Response.redirect(new URL('/login', req.url));
  }

  if (isLoggedIn && pathname.startsWith('/login')) {
    return Response.redirect(new URL('/', req.url));
  }

  if (isLoggedIn && !isPublic && req.auth?.user?.role === 'operator' && !operatorMayOpen(pathname)) {
    return pathname.startsWith('/api/')
      ? Response.json({ error: 'Forbidden' }, { status: 403 })
      : Response.redirect(new URL(OPERATOR_HOME, req.url));
  }
});

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
