import { AxiosError, AxiosHeaders } from 'axios';
import { errorCode, errorMessage } from './client';

function axiosError(status: number | null, data?: unknown) {
  return new AxiosError(
    'x',
    'ERR',
    undefined,
    undefined,
    status === null ? undefined : { status, data, statusText: '', headers: {}, config: { headers: new AxiosHeaders() } },
  );
}

describe('errorMessage', () => {
  it('joins validation messages from the API', () => {
    expect(errorMessage(axiosError(400, { message: ['firstName must be a string', 'joiningDate invalid'] }))).toBe(
      'firstName must be a string. joiningDate invalid',
    );
  });
  it('uses a single API message', () => {
    expect(errorMessage(axiosError(409, { message: 'Another employee already uses this work email' }))).toMatch(/work email/);
  });
  it('explains network failures and rate limits', () => {
    expect(errorMessage(axiosError(null))).toMatch(/Cannot reach the server/);
    expect(errorMessage(axiosError(429, {}))).toMatch(/Too many requests/);
  });
  it('falls back for unknown errors', () => {
    expect(errorMessage(new Error('boom'), 'fallback')).toBe('fallback');
  });
  it('extracts the machine code', () => {
    expect(errorCode(axiosError(423, { code: 'ACCOUNT_LOCKED' }))).toBe('ACCOUNT_LOCKED');
  });
});
