import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function badRequest(message: string): HttpException {
  return new HttpException({ error: message }, HttpStatus.BAD_REQUEST);
}

export function notFound(message: string): HttpException {
  return new HttpException({ error: message }, HttpStatus.NOT_FOUND);
}

export function serviceUnavailable(message: string): HttpException {
  return new HttpException({ error: message }, HttpStatus.SERVICE_UNAVAILABLE);
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();

    if (exception instanceof HttpException) {
      response.status(exception.getStatus()).json(this.body(exception));
      return;
    }

    this.logger.error(`unhandled request failure: ${errorMessage(exception)}`);
    response
      .status(HttpStatus.INTERNAL_SERVER_ERROR)
      .json({ error: errorMessage(exception) });
  }

  private body(exception: HttpException): { error: string } {
    const payload = exception.getResponse();
    if (typeof payload === 'string') return { error: payload };
    if (payload && typeof payload === 'object' && 'error' in payload) {
      const value = (payload as { error: unknown }).error;
      if (typeof value === 'string') return { error: value };
    }
    if (payload && typeof payload === 'object' && 'message' in payload) {
      const value = (payload as { message: unknown }).message;
      if (typeof value === 'string') return { error: value };
      if (Array.isArray(value)) return { error: value.join(', ') };
    }
    return { error: exception.message };
  }
}
