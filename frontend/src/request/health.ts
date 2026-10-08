export async function requestHealth(signal: AbortSignal): Promise<string> {
  const response = await fetch('/api/health', { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('服务返回异常。');
  const body: unknown = await response.json();
  if (
    !body ||
    typeof body !== 'object' ||
    !('success' in body) ||
    body.success !== true ||
    !('data' in body)
  ) {
    throw new Error('服务响应格式不正确。');
  }
  const data = body.data;
  if (
    !data ||
    typeof data !== 'object' ||
    !('status' in data) ||
    data.status !== 'ok' ||
    !('service' in data) ||
    data.service !== 'wechat-article-frame' ||
    !('checkedAt' in data) ||
    typeof data.checkedAt !== 'string' ||
    Number.isNaN(Date.parse(data.checkedAt))
  ) {
    throw new Error('服务响应格式不正确。');
  }
  return data.checkedAt;
}
