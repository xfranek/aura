import { Elysia } from "elysia";

export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public statusCode: number = 400,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function badRequest(code: string, message: string, details?: Record<string, unknown>) {
  return new AppError(code, message, 400, details);
}

export function unauthorized(message = "Unauthorized") {
  return new AppError("UNAUTHORIZED", message, 401);
}

export function notFound(code: string, message = "Not found") {
  return new AppError(code, message, 404);
}

export function conflict(code: string, message: string) {
  return new AppError(code, message, 409);
}

export function unprocessableEntity(code: string, message: string, details?: Record<string, unknown>) {
  return new AppError(code, message, 422, details);
}

export function badGateway(code: string, message: string) {
  return new AppError(code, message, 502);
}

export const errorHandler = new Elysia({ name: "error-handler" }).onError(
  ({ error, set }) => {
    // Check by name since instanceof can fail across module boundaries
    const appError = error as unknown as AppError;
    if (appError.name === "AppError" && appError.code && appError.statusCode) {
      set.status = appError.statusCode;
      return {
        error: {
          code: appError.code,
          message: appError.message,
          ...(appError.details ? { details: appError.details } : {}),
        },
      };
    }

    console.error("Unhandled error:", error);
    set.status = 500;
    return {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred",
      },
    };
  }
);
