import { requireRule } from './errors';
export function paginationWindow(page: number, pageSize: number): { skip: number; take: number } {
  requireRule(Number.isSafeInteger(page) && page >= 1 && Number.isSafeInteger(pageSize) && pageSize >= 1 && pageSize <= 100);
  const skip = (page - 1) * pageSize;
  requireRule(Number.isSafeInteger(skip));
  return { skip, take: pageSize };
}
