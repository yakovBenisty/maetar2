/**
 * מה פתוח לספק (role=operator). רשימה סגורה: רוב נתיבי ה-API בודקים רק שיש התחברות, ולכן
 * נתיב חדש חסום לספקים עד שמוסיפים אותו כאן. בדיקת השייכות לפרויקט נעשית בתוך ה-route.
 */
const PAGES = ['/projects', '/settlement/operator-report'];
const APIS = ['/api/auth', '/api/projects', '/api/expenses', '/api/settlement'];

export const OPERATOR_HOME = '/projects';

export function operatorMayOpen(pathname: string): boolean {
  return [...PAGES, ...APIS].some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
