import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Response } from 'express';
import { QueryFailedError } from 'typeorm';

/**
 * Uniform error body. Never leaks stack traces or SQL. Maps common Postgres
 * constraint errors to 409/400 so clients get a meaningful message.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const req = host.switchToHttp().getRequest();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';
    let code = 'INTERNAL_ERROR';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') message = body;
      else {
        const b = body as { message?: string | string[]; error?: string; code?: string };
        message = b.message ?? exception.message;
        code = b.code ?? (b.error ? b.error.toUpperCase().replace(/\s+/g, '_') : code);
      }
    } else if (exception instanceof QueryFailedError) {
      const err = exception as QueryFailedError & { code?: string; detail?: string };
      if (err.code === '23505') {
        status = HttpStatus.CONFLICT;
        message = 'A record with the same unique value already exists';
        code = 'DUPLICATE';
      } else if (err.code === '23503') {
        status = HttpStatus.CONFLICT;
        message = 'The record is referenced by other data or references a record that does not exist';
        code = 'FOREIGN_KEY';
      } else if (err.code === '22P02') {
        status = HttpStatus.BAD_REQUEST;
        message = 'Invalid identifier format';
        code = 'BAD_REQUEST';
      } else {
        this.logger.error(`DB error ${err.code}: ${err.message}`);
      }
    } else if (exception instanceof Error && exception.name === 'MulterError') {
      const codeName = (exception as Error & { code?: string }).code;
      status = codeName === 'LIMIT_FILE_SIZE' ? HttpStatus.PAYLOAD_TOO_LARGE : HttpStatus.BAD_REQUEST;
      code = codeName ?? 'UPLOAD_ERROR';
      message = codeName === 'LIMIT_FILE_SIZE' ? 'Uploaded file exceeds the size limit' : exception.message;
    } else {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    }

    res.status(status).json({
      statusCode: status,
      code,
      message,
      path: req.url,
      timestamp: new Date().toISOString(),
      requestId: req.id,
    });
  }
}
