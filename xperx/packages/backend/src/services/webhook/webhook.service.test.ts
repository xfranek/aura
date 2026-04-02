import { describe, expect, test, beforeEach, mock, afterEach } from "bun:test";
import { WebhookService } from "./webhook.service";

const PARTNER = {
  id: "partner_1",
  webhookUrl: "https://partner.example.com/webhook",
  webhookSecret: "whsec_abc123",
};

function createMockDb() {
  return {
    query: {
      partners: {
        findFirst: mock(async () => PARTNER),
      },
      webhookLogs: {
        findMany: mock(async () => []),
      },
    },
    insert: mock(() => ({
      values: mock(() => ({
        returning: mock(async () => [{ id: "log_1" }]),
      })),
    })),
    update: mock(() => ({
      set: mock(() => ({
        where: mock(async () => {}),
      })),
    })),
  };
}

describe("WebhookService", () => {
  let service: WebhookService;
  let db: ReturnType<typeof createMockDb>;
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    db = createMockDb();
    service = new WebhookService(db as any);
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  describe("dispatch", () => {
    test("skips silently when partner has no webhookUrl", async () => {
      db.query.partners.findFirst.mockImplementation(async () => ({
        ...PARTNER,
        webhookUrl: null,
        webhookSecret: null,
      }));

      await service.dispatch("partner_1", {
        type: "perk.activated",
        data: {} as any,
      });

      expect(db.insert).not.toHaveBeenCalled();
    });

    test("skips silently when partner has no webhookSecret", async () => {
      db.query.partners.findFirst.mockImplementation(async () => ({
        ...PARTNER,
        webhookSecret: null,
      }));

      await service.dispatch("partner_1", {
        type: "perk.activated",
        data: {} as any,
      });

      expect(db.insert).not.toHaveBeenCalled();
    });

    test("skips when partner not found", async () => {
      db.query.partners.findFirst.mockImplementation(async () => null);

      await service.dispatch("partner_1", {
        type: "perk.activated",
        data: {} as any,
      });

      expect(db.insert).not.toHaveBeenCalled();
    });

    test("inserts webhook log when partner has webhook config", async () => {
      // Mock fetch to prevent actual HTTP
      globalThis.fetch = mock(async () => new Response("OK", { status: 200 })) as any;

      await service.dispatch("partner_1", {
        type: "perk.activated",
        data: {} as any,
      });

      expect(db.insert).toHaveBeenCalled();
    });
  });

  describe("attemptDelivery", () => {
    test("marks as delivered on successful response", async () => {
      globalThis.fetch = mock(async () => new Response("OK", { status: 200 })) as any;

      await service.attemptDelivery(
        "log_1",
        { id: "evt_1", type: "perk.activated", apiVersion: "2024-01-01", createdAt: new Date().toISOString(), data: {} as any },
        "https://partner.example.com/webhook",
        "whsec_test",
        '{"test": true}'
      );

      expect(db.update).toHaveBeenCalled();
      const setArgs = db.update.mock.results[0].value.set.mock.calls[0][0];
      expect(setArgs.status).toBe("delivered");
    });

    test("schedules retry on non-ok response", async () => {
      globalThis.fetch = mock(async () => new Response("Internal Server Error", { status: 500 })) as any;

      await service.attemptDelivery(
        "log_1",
        { id: "evt_1", type: "perk.activated", apiVersion: "2024-01-01", createdAt: new Date().toISOString(), data: {} as any },
        "https://partner.example.com/webhook",
        "whsec_test",
        '{"test": true}'
      );

      expect(db.update).toHaveBeenCalled();
      const setArgs = db.update.mock.results[0].value.set.mock.calls[0][0];
      expect(setArgs.status).toBe("retrying");
    });

    test("schedules retry on fetch error", async () => {
      globalThis.fetch = mock(async () => {
        throw new Error("Network error");
      }) as any;

      await service.attemptDelivery(
        "log_1",
        { id: "evt_1", type: "perk.activated", apiVersion: "2024-01-01", createdAt: new Date().toISOString(), data: {} as any },
        "https://partner.example.com/webhook",
        "whsec_test",
        '{"test": true}'
      );

      expect(db.update).toHaveBeenCalled();
      const setArgs = db.update.mock.results[0].value.set.mock.calls[0][0];
      expect(setArgs.status).toBe("retrying");
      expect(setArgs.httpStatus).toBe(0);
    });

    test("sends correct headers", async () => {
      const fetchMock = mock(async () => new Response("OK", { status: 200 }));
      globalThis.fetch = fetchMock as any;

      await service.attemptDelivery(
        "log_1",
        { id: "evt_1", type: "perk.activated", apiVersion: "2024-01-01", createdAt: new Date().toISOString(), data: {} as any },
        "https://partner.example.com/webhook",
        "whsec_test",
        '{"test": true}'
      );

      const [url, opts] = fetchMock.mock.calls[0];
      expect(url).toBe("https://partner.example.com/webhook");
      expect(opts.method).toBe("POST");
      expect(opts.headers["Content-Type"]).toBe("application/json");
      expect(opts.headers["X-XPerx-Webhook-Id"]).toBe("evt_1");
      expect(opts.headers["X-XPerx-Webhook-Version"]).toBe("2024-01-01");
      expect(opts.headers["X-XPerx-Signature"]).toBeTruthy();
      expect(opts.headers["X-XPerx-Timestamp"]).toBeTruthy();
      expect(opts.body).toBe('{"test": true}');
    });
  });

  describe("processRetries", () => {
    test("does nothing when no pending retries", async () => {
      db.query.webhookLogs.findMany.mockImplementation(async () => []);
      globalThis.fetch = mock(async () => new Response("OK", { status: 200 })) as any;

      await service.processRetries();

      expect((globalThis.fetch as any).mock?.calls?.length ?? 0).toBe(0);
    });

    test("retries pending webhooks and marks delivered on success", async () => {
      db.query.webhookLogs.findMany.mockImplementation(async () => [
        {
          id: "log_1",
          partnerId: "partner_1",
          payload: JSON.stringify({
            id: "evt_1",
            type: "perk.activated",
            apiVersion: "2024-01-01",
            createdAt: new Date().toISOString(),
            data: {},
          }),
          attempts: 1,
          status: "retrying",
        },
      ]);

      globalThis.fetch = mock(async () => new Response("OK", { status: 200 })) as any;

      await service.processRetries();

      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
      expect(db.update).toHaveBeenCalled();
    });

    test("skips retry when partner webhook config removed", async () => {
      db.query.webhookLogs.findMany.mockImplementation(async () => [
        {
          id: "log_1",
          partnerId: "partner_1",
          payload: "{}",
          attempts: 1,
          status: "retrying",
        },
      ]);
      db.query.partners.findFirst.mockImplementation(async () => ({
        ...PARTNER,
        webhookUrl: null,
      }));
      globalThis.fetch = mock(async () => new Response("OK", { status: 200 })) as any;

      await service.processRetries();

      expect(globalThis.fetch).not.toHaveBeenCalled();
    });
  });
});
