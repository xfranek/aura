import { describe, expect, test } from "bun:test";
import {
  AppError,
  badRequest,
  unauthorized,
  notFound,
  conflict,
  unprocessableEntity,
  badGateway,
} from "./errors";

describe("AppError", () => {
  test("creates error with all fields", () => {
    const err = new AppError("TEST_CODE", "test message", 418, { foo: "bar" });
    expect(err.code).toBe("TEST_CODE");
    expect(err.message).toBe("test message");
    expect(err.statusCode).toBe(418);
    expect(err.details).toEqual({ foo: "bar" });
    expect(err.name).toBe("AppError");
  });

  test("defaults statusCode to 400", () => {
    const err = new AppError("CODE", "msg");
    expect(err.statusCode).toBe(400);
  });

  test("is instanceof Error", () => {
    const err = new AppError("CODE", "msg");
    expect(err).toBeInstanceOf(Error);
  });
});

describe("error factories", () => {
  test("badRequest returns 400", () => {
    const err = badRequest("BAD", "bad input");
    expect(err.statusCode).toBe(400);
    expect(err.code).toBe("BAD");
    expect(err.message).toBe("bad input");
  });

  test("badRequest with details", () => {
    const err = badRequest("BAD", "bad input", { field: "email" });
    expect(err.details).toEqual({ field: "email" });
  });

  test("unauthorized returns 401", () => {
    const err = unauthorized("nope");
    expect(err.statusCode).toBe(401);
    expect(err.code).toBe("UNAUTHORIZED");
    expect(err.message).toBe("nope");
  });

  test("unauthorized defaults message", () => {
    const err = unauthorized();
    expect(err.message).toBe("Unauthorized");
  });

  test("notFound returns 404", () => {
    const err = notFound("MISSING", "gone");
    expect(err.statusCode).toBe(404);
    expect(err.code).toBe("MISSING");
    expect(err.message).toBe("gone");
  });

  test("notFound defaults message", () => {
    const err = notFound("MISSING");
    expect(err.message).toBe("Not found");
  });

  test("conflict returns 409", () => {
    const err = conflict("DUP", "already exists");
    expect(err.statusCode).toBe(409);
    expect(err.code).toBe("DUP");
  });

  test("unprocessableEntity returns 422", () => {
    const err = unprocessableEntity("INVALID", "wrong data", { x: 1 });
    expect(err.statusCode).toBe(422);
    expect(err.code).toBe("INVALID");
    expect(err.details).toEqual({ x: 1 });
  });

  test("badGateway returns 502", () => {
    const err = badGateway("UPSTREAM", "service down");
    expect(err.statusCode).toBe(502);
    expect(err.code).toBe("UPSTREAM");
  });
});
