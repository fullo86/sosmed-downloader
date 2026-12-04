import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from "@nestjs/common";
@Catch()
export class ApiFilter implements ExceptionFilter {
  catch(err: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse();
    const status = err instanceof HttpException ? err.getStatus() : 500;
    const body = err instanceof HttpException ? err.getResponse() : null;
    const message =
      typeof body === "object" && body && "message" in body
        ? body.message
        : typeof body === "string"
          ? body
          : "Terjadi kesalahan internal.";
    response
      .status(status)
      .json({
        statusCode: status,
        message: Array.isArray(message) ? message.join(" · ") : message,
      });
  }
}
