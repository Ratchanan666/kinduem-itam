export class AppError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = 'ERROR',
    public details?: unknown
  ) {
    super(message);
  }
}
export const badRequest = (m: string, d?: unknown) => new AppError(400, m, 'BAD_REQUEST', d);
export const unauthorized = (m = 'กรุณาเข้าสู่ระบบ') => new AppError(401, m, 'UNAUTHORIZED');
export const forbidden = (m = 'คุณไม่มีสิทธิ์ดำเนินการนี้') => new AppError(403, m, 'FORBIDDEN');
export const notFound = (m = 'ไม่พบข้อมูล') => new AppError(404, m, 'NOT_FOUND');
export const conflict = (m: string) => new AppError(409, m, 'CONFLICT');

