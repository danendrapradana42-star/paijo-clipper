import { localizeServerMessage } from '../i18n/serverMessageLocalizer';
import { tActive } from '../i18n/translations';

export async function readApiJson<T extends Record<string, unknown>>(
  res: Response,
  fallbackError: string
): Promise<T> {
  const rawText = await res.text();
  const trimmed = rawText.trim();

  if (!trimmed) {
    if (!res.ok) {
      throw new Error(`${fallbackError} (HTTP ${res.status})`);
    }
    return {} as T;
  }

  const looksHtml = /^<!doctype\b|^<html\b|^<head\b|^<body\b/i.test(trimmed);
  if (looksHtml) {
    if (res.status === 504 || res.status === 502 || res.status === 408) {
      throw new Error(tActive('utils.apiTimeout', { status: res.status }));
    }
    throw new Error(tActive('utils.apiHtmlResp', { status: res.status }));
  }

  let data: T;
  try {
    data = JSON.parse(trimmed) as T;
  } catch {
    throw new Error(
      res.ok
        ? tActive('utils.apiInvalidJson')
        : `${fallbackError} (HTTP ${res.status})`
    );
  }

  if (!res.ok) {
    const rawErr = typeof data.error === 'string' && data.error.trim() ? data.error : '';
    const errMsg = rawErr ? localizeServerMessage(rawErr) : fallbackError;
    throw new Error(errMsg);
  }

  return data;
}
