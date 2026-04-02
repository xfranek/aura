import {
  startTransition,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import QRCode from "qrcode";
import type { BerkshireDemoState } from "./demo-contract";

const faqs = [
  {
    q: "What can I use to prove shareholder status?",
    a: [
      "A statement from an investment account showing you own Berkshire stock",
      "Stock certificate",
      "A copy of an e-mail or direct mail from us about this year's sale",
      "Any previous year's shareholder badge",
    ],
  },
  {
    q: "When and where can I pick up my Berkshire lanyard?",
    a: [
      "Lanyards will be available for pickup Friday, May 1st and Saturday, May 2nd at the north and south entrances in the main furniture building.",
    ],
  },
  {
    q: "Will the Berkshire offers be available online?",
    a: [
      "Yes! We're happy to once again offer exclusive online savings for shareholders. To ensure that we can provide the best possible service to our customers, purchase restrictions may apply by region. Shop in store or use your NFM card to buy online and pick up at our store.",
    ],
  },
  {
    q: "Will NFM be hosting a Picnic?",
    a: [
      "Yes, our picnic will be held on Saturday, May 2nd from 4-8pm at our Omaha store, featuring food, festivities and exclusive offers for Berkshire shareholders. Our Omaha store will also be open until 10pm for anyone who wants to shop after the picnic.",
    ],
  },
];

const categories = [
  {
    name: "Furniture",
    img: "/images/furniture.jpg",
    alt: "deep chocolate colored wooden dining set with off-white colored upholstered seats",
  },
  {
    name: "Electronics",
    img: "/images/electronics.jpg",
    alt: "large flat screen TV mounted on a wall in a modern living room",
  },
  {
    name: "Appliances",
    img: "/images/appliances.jpg",
    alt: "stainless steel kitchen appliances",
  },
  {
    name: "Rugs",
    img: "/images/rugs.jpg",
    alt: "colorful area rug in a living room",
  },
  {
    name: "Home Decor",
    img: "/images/home-decor.jpg",
    alt: "decorative home accessories",
  },
  {
    name: "Outdoor",
    img: "/images/outdoor.jpg",
    alt: "outdoor patio furniture set",
  },
];

const panelStyle: CSSProperties = {
  background: "#fff",
  border: "1px solid #dcdcdc",
  borderRadius: 10,
  boxShadow: "0 10px 24px rgba(0, 0, 0, 0.06)",
};

const buttonBase: CSSProperties = {
  borderRadius: 4,
  cursor: "pointer",
  fontWeight: 700,
  fontSize: 13,
  padding: "11px 16px",
  transition: "opacity 150ms ease",
};

function formatTime(value: string | null | undefined): string {
  if (!value) return "Not yet";
  return new Date(value).toLocaleString();
}

function formatHash(value: string | null | undefined): string {
  if (!value) return "Not available";
  if (value.length <= 18) return value;
  return `${value.slice(0, 10)}…${value.slice(-8)}`;
}

function extractErrorMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== "object") return fallback;
  const error = (payload as { error?: { message?: string } }).error;
  return error?.message ?? fallback;
}

function ActionButton({
  children,
  pending,
  disabled,
  tone = "primary",
  onClick,
}: {
  children: string;
  pending: boolean;
  disabled?: boolean;
  tone?: "primary" | "secondary" | "outline";
  onClick: () => void;
}) {
  const styles: Record<NonNullable<typeof tone>, CSSProperties> = {
    primary: {
      background: "#2d6b2d",
      color: "#fff",
      border: "1px solid #2d6b2d",
    },
    secondary: {
      background: "#111",
      color: "#fff",
      border: "1px solid #111",
    },
    outline: {
      background: "#fff",
      color: "#2d6b2d",
      border: "1px solid #2d6b2d",
    },
  };

  return (
    <button
      disabled={disabled || pending}
      onClick={onClick}
      style={{
        ...buttonBase,
        ...styles[tone],
        opacity: disabled || pending ? 0.55 : 1,
      }}
    >
      {pending ? "Working..." : children}
    </button>
  );
}

function FactRow({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        gap: 20,
        padding: "10px 0",
        borderBottom: "1px solid #efefef",
        fontSize: 13,
      }}
    >
      <span style={{ color: "#666" }}>{label}</span>
      <span
        style={{
          color: "#222",
          fontWeight: 600,
          textAlign: "right",
          wordBreak: "break-word",
        }}
      >
        {value}
      </span>
    </div>
  );
}

function mapEventLabel(type: string): string {
  switch (type) {
    case "perk.activated":
      return "Activated";
    case "perk.reactivated":
      return "Active again";
    case "perk.revoked":
      return "Lost status";
    default:
      return type;
  }
}

export default function App() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [state, setState] = useState<BerkshireDemoState | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const bootstrappedRef = useRef(false);

  const deferredInbox = useDeferredValue(state?.webhookInbox ?? []);

  const loadState = useEffectEvent(async () => {
    const response = await fetch("/api/state");
    if (!response.ok) {
      if (!state) {
        throw new Error("Berkshire demo server is not reachable");
      }
      return;
    }

    const payload = (await response.json()) as BerkshireDemoState;
    startTransition(() => {
      setState(payload);
    });
  });

  const bootstrapPartner = useEffectEvent(async () => {
    try {
      const response = await fetch("/api/demo/bootstrap", { method: "POST" });
      const payload = (await response.json().catch(() => null)) as
        | BerkshireDemoState
        | { error?: { message?: string } }
        | null;

      if (!response.ok) {
        throw new Error(extractErrorMessage(payload, "Failed to prepare Berkshire demo"));
      }

      startTransition(() => {
        setState(payload as BerkshireDemoState);
      });
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to prepare Berkshire demo");
    }
  });

  useEffect(() => {
    let cancelled = false;

    const sync = async () => {
      try {
        await loadState();
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load Berkshire demo state");
        }
      }
    };

    void sync();

    const pollMs =
      state?.session && !["verified", "failed", "expired"].includes(state.session.status)
        ? 1200
        : 2500;
    const handle = window.setInterval(() => {
      void sync();
    }, pollMs);

    return () => {
      cancelled = true;
      window.clearInterval(handle);
    };
  }, [loadState, state?.session?.status]);

  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    void bootstrapPartner();
  }, [bootstrapPartner]);

  useEffect(() => {
    let active = true;
    const qrContent = state?.session?.qrContent;

    if (!qrContent) {
      setQrDataUrl(null);
      return;
    }

    void QRCode.toDataURL(qrContent, {
      width: 220,
      margin: 1,
      color: {
        dark: "#2d6b2d",
        light: "#ffffff",
      },
    })
      .then((nextUrl) => {
        if (active) {
          setQrDataUrl(nextUrl);
        }
      })
      .catch(() => {
        if (active) {
          setQrDataUrl(null);
        }
      });

    return () => {
      active = false;
    };
  }, [state?.session?.qrContent]);

  async function runAction(
    path: string,
    body?: unknown,
    successMessage?: string
  ) {
    setPendingAction(path);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch(path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => null)) as
        | BerkshireDemoState
        | { error?: { message?: string } }
        | null;

      if (!response.ok) {
        throw new Error(
          extractErrorMessage(payload, `Request failed with status ${response.status}`)
        );
      }

      startTransition(() => {
        setState(payload as BerkshireDemoState);
      });
      if (successMessage) {
        setNotice(successMessage);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setPendingAction(null);
    }
  }

  const latestEvent = state?.webhookInbox?.[0]?.event ?? null;
  const activity = useMemo(
    () =>
      deferredInbox.filter((entry) =>
        ["perk.activated", "perk.revoked", "perk.reactivated"].includes(entry.event.type)
      ),
    [deferredInbox]
  );

  const entitlementTitle =
    latestEvent?.type === "perk.reactivated"
      ? "Active again"
      : latestEvent?.type === "perk.revoked"
        ? "Lost status"
        : state?.entitlement?.status === "active"
          ? "Active"
          : "Waiting for activation";

  return (
    <div
      style={{
        fontFamily: "'Figtree', 'Helvetica Neue', Arial, sans-serif",
        color: "#222",
        margin: 0,
        background: "#fff",
      }}
    >
      <div
        style={{
          background: "#1b1b1b",
          color: "#fff",
          fontSize: 12,
          padding: "7px 20px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 16,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" }}>
          <span>📋 Shop Ads</span>
          <span>🏷️ Shop Sale</span>
          <span>⚡ Super Deals</span>
          <span style={{ color: "#bbb" }}>
            Need Help? Call <strong style={{ color: "#fff" }}>1-800-336-9136</strong>
          </span>
        </div>
        <div style={{ fontSize: 12 }}>📍 My Location: <u>Omaha, NE (68114)</u></div>
      </div>

      <div
        style={{
          background: "#fff",
          borderBottom: "1px solid #ddd",
          padding: "8px 20px",
          display: "flex",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <img src="/images/logo.svg" alt="Nebraska Furniture Mart" style={{ height: 42 }} />
        <button
          style={{
            background: "#2d6b2d",
            color: "#fff",
            border: "none",
            borderRadius: 4,
            padding: "9px 18px",
            fontSize: 13,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          Products <span style={{ fontSize: 10 }}>▾</span>
        </button>
        <button
          style={{
            background: "#f3f3f3",
            border: "1px solid #ccc",
            borderRadius: 4,
            padding: "9px 18px",
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          Services <span style={{ fontSize: 10 }}>▾</span>
        </button>
        <div
          style={{
            flex: 1,
            minWidth: 240,
            display: "flex",
            border: "2px solid #2d6b2d",
            borderRadius: 4,
            overflow: "hidden",
            marginLeft: 8,
          }}
        >
          <input
            placeholder="What can we help you find?"
            style={{
              flex: 1,
              border: "none",
              padding: "10px 14px",
              fontSize: 14,
              outline: "none",
            }}
          />
          <button
            style={{
              background: "#2d6b2d",
              color: "#fff",
              border: "none",
              padding: "0 16px",
              cursor: "pointer",
              fontSize: 16,
            }}
          >
            🔍
          </button>
        </div>
        <span style={{ fontSize: 13, cursor: "pointer", whiteSpace: "nowrap" }}>
          👤 Account / Bill Pay <span style={{ fontSize: 10 }}>▾</span>
        </span>
        <span style={{ fontSize: 20, cursor: "pointer" }}>🛒</span>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
          background: "#eaf5e6",
          textAlign: "center",
          padding: "10px 0",
          fontSize: 13,
          borderBottom: "1px solid #d5e8cf",
        }}
      >
        <div>
          <strong>FREE SHIPPING</strong> available!{" "}
          <a href="#" style={{ color: "#2d6b2d" }}>
            View details
          </a>
        </div>
        <div>
          <strong>Easter SALE</strong> Up to 55% off furniture, flooring, & more.{" "}
          <a href="#" style={{ color: "#2d6b2d" }}>
            Shop deals
          </a>
        </div>
        <div>
          <strong>Long-term financing available</strong> Finance your way, every single day.{" "}
          <a href="#" style={{ color: "#2d6b2d" }}>
            Explore options
          </a>
        </div>
      </div>

      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "20px 24px 0" }}>
        <div style={{ fontSize: 12, color: "#666", marginBottom: 6 }}>
          <a href="#" style={{ color: "#666", textDecoration: "none" }}>
            Home
          </a>{" "}
          &gt;{" "}
          <a href="#" style={{ color: "#666", textDecoration: "none" }}>
            Berkshire
          </a>
        </div>
        <h1 style={{ fontSize: 26, fontWeight: 400, margin: "0 0 24px" }}>Berkshire</h1>
      </div>

      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "0 24px 0" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            borderBottom: "8px solid #41a928",
            paddingBottom: 32,
            gap: 24,
            flexWrap: "wrap",
          }}
        >
          <div style={{ flex: "1 1 420px", textAlign: "center", padding: "0 16px" }}>
            <h2 style={{ fontSize: 34, fontWeight: 700, marginBottom: 12 }}>Berkshire Sale</h2>
            <p
              style={{
                fontSize: 15,
                color: "#444",
                lineHeight: 1.7,
                maxWidth: 480,
                margin: "0 auto 16px",
              }}
            >
              We&apos;re excited to see shareholders along with their families and
              friends at the store this year! As always, we&apos;re ready to celebrate
              the occasion with NFM&apos;s exclusive Berkshire Shareholder Pricing.
            </p>
            <p style={{ fontSize: 15, margin: "16px 0 4px" }}>
              Shareholder Pricing will be available this year from
            </p>
            <h3 style={{ fontSize: 22, fontWeight: 700, margin: "4px 0" }}>
              Wednesday,&nbsp;April&nbsp;22 – Tuesday,&nbsp;May&nbsp;5
            </h3>
            <p style={{ fontSize: 13, color: "#888", marginTop: 8 }}>
              Check back soon for additional updates and information.
            </p>
          </div>
          <div style={{ flex: "1 1 280px", display: "flex", justifyContent: "center" }}>
            <img
              src="/images/warren.jpg"
              alt="Warren Buffett Illustrated Portrait"
              style={{ maxWidth: "100%", height: "auto", maxHeight: 340 }}
            />
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "28px 24px 0" }}>
        <div
          style={{
            ...panelStyle,
            background:
              "linear-gradient(180deg, rgba(234, 245, 230, 0.85) 0%, rgba(255, 255, 255, 1) 24%)",
            padding: 24,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              gap: 16,
              flexWrap: "wrap",
              marginBottom: 18,
            }}
          >
            <div>
              <div
                style={{
                  display: "inline-block",
                  background: "#111",
                  color: "#fff",
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: 0.4,
                  padding: "6px 10px",
                  borderRadius: 999,
                  marginBottom: 10,
                }}
              >
                LIVE xPerx DEMO
              </div>
              <h3 style={{ fontSize: 24, margin: "0 0 8px" }}>
                Scan to unlock Berkshire shareholder pricing
              </h3>
              <p style={{ margin: 0, fontSize: 14, color: "#555", lineHeight: 1.7 }}>
                Generate the xPerx partner QR directly on the Berkshire page, scan it
                from the Castar app in the Perks tab, and Berkshire updates the
                shareholder discount from signed xPerx webhooks in real time.
              </p>
            </div>
            <div style={{ minWidth: 220, fontSize: 12, color: "#555" }}>
              <div style={{ fontWeight: 700, color: "#222", marginBottom: 8 }}>
                Berkshire demo status
              </div>
              <div style={{ lineHeight: 1.8 }}>
                Partner: {state?.connection.connected ? "Connected" : "Preparing"}
                <br />
                Wallet: {state?.mockWallet.address ?? "Not configured"}
                <br />
                Backend: {state?.connection.backendBaseUrl ?? "http://localhost:3000/v1"}
              </div>
            </div>
          </div>

          {(error || notice) && (
            <div
              style={{
                marginBottom: 18,
                borderRadius: 8,
                padding: "12px 14px",
                fontSize: 13,
                border: `1px solid ${error ? "#e0b1b1" : "#c9dfc0"}`,
                background: error ? "#fff3f3" : "#eef8ea",
                color: error ? "#8b2d2d" : "#245423",
              }}
            >
              {error ?? notice}
            </div>
          )}

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
              gap: 18,
              alignItems: "start",
            }}
          >
            <div style={{ ...panelStyle, padding: 20 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <div>
                  <strong style={{ fontSize: 16 }}>Generate Berkshire QR</strong>
                  <p style={{ margin: "8px 0 0", fontSize: 13, color: "#666", lineHeight: 1.6 }}>
                    This is the only step on the partner page. Castar scans this QR and
                    xPerx handles the onchain verification and attestation flow.
                  </p>
                </div>
                <div style={{ fontSize: 12, color: "#666", textAlign: "right" }}>
                  Session status
                  <div style={{ fontWeight: 700, color: "#222", marginTop: 6 }}>
                    {state?.session?.status ?? "idle"}
                  </div>
                </div>
              </div>

              <div
                style={{
                  marginTop: 16,
                  display: "flex",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <ActionButton
                  pending={pendingAction === "/api/demo/start"}
                  tone="secondary"
                  onClick={() =>
                    void runAction(
                      "/api/demo/start",
                      undefined,
                      "QR session created through the xPerx Partner SDK."
                    )
                  }
                >
                  Generate QR
                </ActionButton>
              </div>

              <div
                style={{
                  marginTop: 18,
                  display: "grid",
                  gridTemplateColumns: "220px 1fr",
                  gap: 20,
                  alignItems: "center",
                }}
              >
                <div
                  style={{
                    width: 220,
                    height: 220,
                    borderRadius: 10,
                    border: "1px solid #dfdfdf",
                    display: "grid",
                    placeItems: "center",
                    background: "#fff",
                    overflow: "hidden",
                    justifySelf: "center",
                  }}
                >
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="xPerx Berkshire shareholder verification QR code"
                      style={{ width: "100%", height: "100%", objectFit: "contain" }}
                    />
                  ) : (
                    <div style={{ padding: 16, textAlign: "center", fontSize: 13, color: "#888" }}>
                      Generate a QR session to display the Castar scan code.
                    </div>
                  )}
                </div>

                <div>
                  <FactRow label="Expires" value={formatTime(state?.session?.expiresAt)} />
                  <FactRow
                    label="Session ID"
                    value={formatHash(state?.session?.sessionId ?? "Not created")}
                  />
                  <FactRow
                    label="6-digit code"
                    value={state?.session?.shortCode ?? "Waiting"}
                  />
                  <FactRow
                    label="QR Content"
                    value={state?.session?.qrContent ? "Ready for Castar scan" : "Waiting"}
                  />
                  <div style={{ marginTop: 12, fontSize: 12, color: "#666", lineHeight: 1.7 }}>
                    Can&apos;t scan? Tap <strong>Enter 6-digit code</strong> under the Castar QR
                    scanner and type the code shown here.
                  </div>
                </div>
              </div>
            </div>

            <div style={{ ...panelStyle, padding: 20 }}>
              <strong style={{ fontSize: 16 }}>Benefit Status</strong>
              <p style={{ margin: "8px 0 14px", fontSize: 13, color: "#666", lineHeight: 1.6 }}>
                Berkshire trusts signed xPerx webhooks. When the claim activates, this
                card flips live. When the holding is sold and xPerx revokes it, the
                partner status updates here too.
              </p>
              <div
                style={{
                  borderRadius: 10,
                  padding: "18px 16px",
                  background:
                    state?.entitlement?.status === "active" ? "#eef8ea" : "#f6f6f6",
                  border: `1px solid ${
                    state?.entitlement?.status === "active" ? "#c9dfc0" : "#e1e1e1"
                  }`,
                }}
              >
                <div style={{ fontSize: 12, color: "#666", marginBottom: 6 }}>
                  Current entitlement
                </div>
                <div style={{ fontSize: 24, fontWeight: 700, marginBottom: 8 }}>
                  {entitlementTitle}
                </div>
                <div style={{ fontSize: 13, color: "#555", lineHeight: 1.7 }}>
                  Reason: {state?.entitlement?.reason ?? "Not yet"}
                  <br />
                  Wallet: {state?.entitlement?.walletAddress ?? state?.mockWallet.address ?? "N/A"}
                  <br />
                  Updated: {formatTime(state?.entitlement?.updatedAt ?? latestEvent?.createdAt)}
                </div>
              </div>

              <div style={{ marginTop: 16 }}>
                <FactRow
                  label="Attestation UID"
                  value={formatHash(
                    state?.entitlement?.attestationUid ??
                      state?.session?.verification?.attestationUID
                  )}
                />
                <FactRow
                  label="Claim transaction"
                  value={formatHash(state?.session?.verification?.txHash)}
                />
              </div>
            </div>
          </div>

          <div style={{ ...panelStyle, padding: 20, marginTop: 18 }}>
            <strong style={{ fontSize: 16 }}>Signed Webhook Activity</strong>
            <p style={{ margin: "8px 0 14px", fontSize: 13, color: "#666", lineHeight: 1.6 }}>
              Berkshire receives `perk.activated`, `perk.revoked`, and `perk.reactivated`
              webhooks from xPerx and applies them only after signature verification.
            </p>
            <div style={{ display: "grid", gap: 12 }}>
              {activity.length === 0 ? (
                <div
                  style={{
                    border: "1px dashed #d8d8d8",
                    borderRadius: 8,
                    padding: 16,
                    fontSize: 13,
                    color: "#888",
                  }}
                >
                  No signed webhooks received yet.
                </div>
              ) : (
                activity.slice(0, 6).map((entry) => (
                  <div
                    key={`${entry.event.id}:${entry.receivedAt}`}
                    style={{
                      border: "1px solid #e6e6e6",
                      borderRadius: 8,
                      padding: 14,
                      background: "#fafafa",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 12,
                        flexWrap: "wrap",
                        marginBottom: 8,
                      }}
                    >
                      <strong>{mapEventLabel(entry.event.type)}</strong>
                      <span style={{ fontSize: 12, color: "#777" }}>
                        {formatTime(entry.receivedAt)}
                      </span>
                    </div>
                    <div style={{ fontSize: 13, color: "#555", lineHeight: 1.7 }}>
                      Attestation: {formatHash(entry.event.data.claim.attestationUid)}
                      <br />
                      Wallet: {entry.event.data.subject.walletAddress}
                      <br />
                      Balance: {entry.event.data.balance.current} /{" "}
                      {entry.event.data.balance.required}
                      <br />
                      Applied: {entry.applied ? "true" : "false"}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      <div
        style={{
          maxWidth: 1100,
          margin: "0 auto",
          padding: "40px 24px",
          textAlign: "center",
        }}
      >
        <h3 style={{ fontSize: 22, fontWeight: 600, marginBottom: 28 }}>
          Whole-home savings — all day, every day
        </h3>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: 20,
          }}
        >
          {categories.map((category) => (
            <a key={category.name} href="#" style={{ textDecoration: "none", color: "#222" }}>
              <div
                style={{
                  width: "100%",
                  aspectRatio: "1 / 1.1",
                  borderRadius: 6,
                  overflow: "hidden",
                  border: "1px solid #e0e0e0",
                  marginBottom: 8,
                }}
              >
                <img
                  src={category.img}
                  alt={category.alt}
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              </div>
              <div style={{ fontSize: 14, fontWeight: 400 }}>{category.name}</div>
            </a>
          ))}
        </div>
      </div>

      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "20px 24px 60px" }}>
        <h2
          style={{
            fontSize: 22,
            fontWeight: 600,
            textAlign: "center",
            margin: "0 0 0",
            padding: "0 0 16px",
            position: "relative",
          }}
        >
          <span
            style={{
              background: "#fff",
              padding: "0 20px",
              position: "relative",
              zIndex: 1,
            }}
          >
            FAQs
          </span>
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: "50%",
              borderTop: "1px solid #ddd",
              zIndex: 0,
            }}
          />
        </h2>
        {faqs.map((faq, index) => (
          <div key={faq.q} style={{ borderBottom: "1px solid #e0e0e0" }}>
            <div
              onClick={() => setOpenFaq(openFaq === index ? null : index)}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "16px 0",
                cursor: "pointer",
              }}
            >
              <h4 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>{faq.q}</h4>
              <span
                style={{
                  fontSize: 22,
                  color: "#888",
                  fontWeight: 300,
                  flexShrink: 0,
                  marginLeft: 16,
                }}
              >
                {openFaq === index ? "−" : "+"}
              </span>
            </div>
            {openFaq === index && (
              <div style={{ paddingBottom: 16 }}>
                {faq.a.length === 1 ? (
                  <p style={{ margin: 0, fontSize: 14, color: "#555", lineHeight: 1.7 }}>
                    {faq.a[0]}
                  </p>
                ) : (
                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: 20,
                      lineHeight: 1.8,
                      fontSize: 14,
                      color: "#555",
                    }}
                  >
                    {faq.a.map((answer) => (
                      <li key={answer}>{answer}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      <div
        style={{
          background: "#f5f5f5",
          padding: "24px 32px",
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          gap: 40,
          borderTop: "1px solid #e0e0e0",
          flexWrap: "wrap",
        }}
      >
        <div>
          <strong style={{ fontSize: 16 }}>Personalize your shopping trip</strong>
          <br />
          <span style={{ fontSize: 13, color: "#666" }}>
            Explore our huge selection with expert help.{" "}
            <a href="#" style={{ color: "#2d6b2d" }}>
              Learn more
            </a>
          </span>
        </div>
        <div style={{ fontSize: 13 }}>
          <strong>Options to connect:</strong>
          <br />
          📅 Book an appointment &nbsp;&nbsp; 💬 Talk with or message a sales expert
        </div>
        <button
          style={{
            border: "1px solid #333",
            background: "#fff",
            padding: "10px 28px",
            borderRadius: 4,
            cursor: "pointer",
            fontWeight: 600,
            fontSize: 14,
          }}
        >
          Connect now
        </button>
      </div>

      <div
        style={{
          background: "#1b1b1b",
          color: "#fff",
          padding: "16px 32px",
          display: "flex",
          alignItems: "center",
          gap: 20,
          flexWrap: "wrap",
        }}
      >
        <div style={{ flex: 1, minWidth: 240 }}>
          <strong style={{ fontSize: 16 }}>Sign up for NFM deals</strong>
          <br />
          <span style={{ fontSize: 12, opacity: 0.6 }}>
            Save $10 on your next purchase of $249 or more!
          </span>
        </div>
        <button
          style={{
            border: "1px solid #fff",
            background: "transparent",
            color: "#fff",
            padding: "8px 22px",
            borderRadius: 4,
            cursor: "pointer",
            fontWeight: 600,
            fontSize: 13,
          }}
        >
          Sign up
        </button>
        <div style={{ display: "flex", gap: 14, fontSize: 16, marginLeft: 20, flexWrap: "wrap" }}>
          {["facebook", "instagram", "pinterest", "X", "youtube", "tiktok"].map((name) => (
            <span key={name} style={{ cursor: "pointer", opacity: 0.7, fontSize: 12 }}>
              {name}
            </span>
          ))}
        </div>
      </div>

      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "32px 24px" }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
            textAlign: "center",
            marginBottom: 32,
            gap: 16,
            fontSize: 12,
            color: "#555",
            borderBottom: "1px solid #e0e0e0",
            paddingBottom: 24,
          }}
        >
          {[
            "🚚 Delivery Offers",
            "💸 Coupon Codes",
            "📦 Free & Fast Pickup",
            "💳 NFM Credit Services",
            "🏠 Home Services",
            "✅ Protection Plans",
          ].map((item) => (
            <div key={item}>{item}</div>
          ))}
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 24,
            fontSize: 12,
            color: "#666",
            lineHeight: 2.2,
          }}
        >
          <div>
            <strong style={{ color: "#333", fontSize: 13 }}>Customer Assistance</strong>
            <br />
            Sign In / Bill Pay
            <br />
            Customer Service
            <br />
            Credit Services
            <br />
            Order Status
            <br />
            Shipping and Delivery
            <br />
            Return Policy
            <br />
            Protection Plans
            <br />
            FAQs
            <br />
            Help Topics
            <br />
            Buying Guides
            <br />
            Find a Wishlist
            <br />
            Product Recalls
            <br />
            Gift Cards
            <br />
            Rebate Center
          </div>
          <div>
            <strong style={{ color: "#333", fontSize: 13 }}>Our Company</strong>
            <br />
            About Us
            <br />
            Careers
            <br />
            Contact Us
            <br />
            Low Price Guarantee
            <br />
            NFM Community
            <br />
            Events
            <br />
            NFM Home Stories
            <br />
            Podcast
            <br />
            NFM Home Team Athletes
            <br />
            Employee Hub
          </div>
          <div>
            <strong style={{ color: "#333", fontSize: 13 }}>Locations</strong>
            <br />
            See All Locations
            <br />
            Omaha
            <br />
            Mrs B&apos;s
            <br />
            Kansas City
            <br />
            Des Moines
            <br />
            Dallas-Fort Worth
            <br />
            Austin
          </div>
          <div>
            <div style={{ marginBottom: 16 }}>
              <strong style={{ color: "#333", fontSize: 13 }}>💳 NFM Credit Card</strong>
              <br />
              Your key to incredible savings!
              <br />
              <a href="#" style={{ color: "#2d6b2d", fontWeight: 600 }}>
                Apply Now
              </a>
            </div>
            <div style={{ marginBottom: 16 }}>
              <strong style={{ color: "#333", fontSize: 13 }}>Need help?</strong>
              <br />
              Call us at <strong>1-800-336-9136</strong>
              <br />
              <a href="#" style={{ color: "#2d6b2d" }}>
                Contact Us
              </a>
            </div>
            <div>
              <strong style={{ color: "#333", fontSize: 13 }}>
                Share your feedback with us
              </strong>
              <br />
              We would like your input on how we can improve NFM.
              <br />
              <a href="#" style={{ color: "#2d6b2d" }}>
                Submit Feedback
              </a>
            </div>
          </div>
        </div>
        <div
          style={{
            borderTop: "1px solid #e0e0e0",
            marginTop: 28,
            paddingTop: 16,
            display: "flex",
            justifyContent: "space-between",
            fontSize: 11,
            color: "#999",
            gap: 16,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            <a href="#" style={{ color: "#999" }}>
              Privacy Policy
            </a>
            <a href="#" style={{ color: "#999" }}>
              Privacy Choices
            </a>
            <a href="#" style={{ color: "#999" }}>
              Terms & Conditions
            </a>
            <a href="#" style={{ color: "#999" }}>
              Terms of Use
            </a>
          </div>
          <div>&copy; 2026 NFM. All Rights Reserved.</div>
        </div>
      </div>
    </div>
  );
}
