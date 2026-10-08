import { Controller } from 'egg';
import { z } from 'zod';
import { ApiError } from '../lib/api-error';

const healthQuery = z.object({ detail: z.enum(['basic', 'full']).optional() }).strict();

export default class HealthController extends Controller {
  async index() {
    const parsed = healthQuery.safeParse(this.ctx.query);
    if (!parsed.success) {
      throw new ApiError(
        400,
        'INVALID_PARAMETER',
        '请求参数不正确。',
        parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      );
    }
    const data = await this.ctx.business.health.check(parsed.data.detail ?? 'basic');
    this.ctx.body = { success: true, data };
  }
}
