export class HttpError extends Error {
  readonly statusCode: number;
  readonly code?: string;

  constructor(statusCode: number, message: string, code?: string) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    if (code !== undefined) {
      this.code = code;
    }
  }
}

export const errorHandler = (statusCode: number, message: string, code?: string): HttpError =>
  new HttpError(statusCode, message, code);
