import { Service } from 'egg';

export default class RuntimeService extends Service {
  async inspect() {
    return {
      checkedAt: new Date().toISOString(),
      nodeVersion: process.versions.node,
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }
}
