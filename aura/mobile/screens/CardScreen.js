import { useState, useEffect, useRef, useCallback } from 'react';
import { StyleSheet, Text, View, ScrollView, TouchableOpacity, Image, ActivityIndicator, RefreshControl } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { CornerDownLeft, CreditCard, Eye, EyeOff, Copy, Snowflake, Check } from 'lucide-react-native';
import * as Crypto from 'expo-crypto';
import * as Clipboard from 'expo-clipboard';
import { C } from '../theme';
import { useApp } from '../store';
import { api } from '../api';
import { fmtUsd, fmtUsdParts } from '../data';
import { stock } from '../stocks';

const BRIDGE_PCI_BASE = 'https://cards-pci.sandbox.bridge.xyz/v0';
const REVEAL_DURATION = 30_000; // 30 seconds

// ── Crypto helpers ──

function bytesToHex(bytes) {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

async function generateClientNonce(clientSecret, clientTimestamp) {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(clientSecret);
  const messageData = encoder.encode(`nonce:${clientTimestamp}`);
  const cryptoKey = await crypto.subtle.importKey(
    'raw', keyData, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, messageData);
  return btoa(String.fromCharCode(...new Uint8Array(signature)));
}

async function revealCardDetails() {
  // 1. Generate client secret
  const randomBytes = Crypto.getRandomBytes(32);
  const clientSecret = bytesToHex(randomBytes);

  // 2. Timestamp
  const clientTimestamp = Math.floor(Date.now() / 1000);

  // 3. Derive nonce
  const clientNonce = await generateClientNonce(clientSecret, clientTimestamp);

  // 4. Get ephemeral key from our backend
  const { ephemeral_key } = await api.ephemeralKey(clientNonce);

  // 5. Call Bridge PCI endpoint directly
  const url = `${BRIDGE_PCI_BASE}/card_details/?secret=${encodeURIComponent(clientSecret)}&timestamp=${clientTimestamp}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${ephemeral_key}` },
  });
  if (!res.ok) throw new Error(`Bridge PCI ${res.status}`);

  // 6. Return sensitive data (do NOT persist)
  return res.json();
}

// ── Helpers ──

function formatPan(pan) {
  if (!pan) return '';
  return pan.replace(/(.{4})/g, '$1 ').trim();
}

function groupByDate(txList) {
  if (!txList || txList.length === 0) return [];
  const groups = {};
  const today = new Date().toDateString();
  const yesterday = new Date(Date.now() - 86400000).toDateString();

  for (const tx of txList) {
    const d = new Date(tx.timestamp);
    let label;
    if (d.toDateString() === today) label = 'Today';
    else if (d.toDateString() === yesterday) label = 'Yesterday';
    else label = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

    if (!groups[label]) groups[label] = [];
    groups[label].push({
      ...tx,
      time: d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
    });
  }
  return Object.entries(groups).map(([date, items]) => ({ date, items }));
}

// ── No-card placeholder with 3-step Bridge flow ──

const STEP_LABELS = {
  idle:       { title: 'No card yet', desc: 'Get an Aura Card to spend against your portfolio and earn cashback in xStocks.' },
  creating:   { title: 'Creating card...', desc: 'Setting up your account with our card issuer.' },
  verifying:  { title: 'Verifying identity...', desc: 'This usually takes a few seconds. Please wait.' },
  provisioning: { title: 'Provisioning card...', desc: 'Almost there — issuing your virtual card.' },
};

function NoCardPlaceholder({ onCardReady }) {
  const [step, setStep] = useState('idle'); // idle | creating | verifying | provisioning
  const [error, setError] = useState(null);
  const pollRef = useRef(null);

  // Cleanup polling on unmount
  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  async function handleCreate() {
    setStep('creating');
    setError(null);
    try {
      const res = await api.createCard();

      if (res.status === 'provisioned') {
        // Card already exists — go straight to details
        onCardReady();
        return;
      }

      // pending_approval — start polling
      setStep('verifying');
      startPolling();
    } catch (e) {
      setError(e.message);
      setStep('idle');
    }
  }

  function startPolling() {
    pollRef.current = setInterval(async () => {
      try {
        const res = await api.cardStatus();

        if (res.status === 'provisioned') {
          clearInterval(pollRef.current);
          pollRef.current = null;
          onCardReady();
          return;
        }

        if (res.status === 'approved') {
          clearInterval(pollRef.current);
          pollRef.current = null;
          await provision();
          return;
        }

        // still pending_approval — keep polling
      } catch (e) {
        clearInterval(pollRef.current);
        pollRef.current = null;
        setError(e.message);
        setStep('idle');
      }
    }, 3000);
  }

  async function provision() {
    setStep('provisioning');
    try {
      await api.provisionCard();
      onCardReady();
    } catch (e) {
      setError(e.message);
      setStep('idle');
    }
  }

  const busy = step !== 'idle';
  const { title, desc } = STEP_LABELS[step];

  return (
    <View style={styles.placeholderWrap}>
      <View style={styles.placeholderIconRing}>
        {busy
          ? <ActivityIndicator size="large" color={C.accent} />
          : <CreditCard size={32} color={C.accent} strokeWidth={1.2} />
        }
      </View>
      <Text style={styles.placeholderTitle}>{title}</Text>
      <Text style={styles.placeholderDesc}>{desc}</Text>
      {error && <Text style={styles.errorText}>{error}</Text>}
      {!busy && (
        <TouchableOpacity style={styles.orderBtn} activeOpacity={0.7} onPress={handleCreate}>
          <Text style={styles.orderBtnText}>Create Card</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// ── Copy button ──

function CopyButton({ value }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    if (!value) return;
    await Clipboard.setStringAsync(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <TouchableOpacity onPress={handleCopy} activeOpacity={0.6} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
      {copied
        ? <Check size={14} color={C.green} strokeWidth={2} />
        : <Copy size={14} color={C.muted} strokeWidth={1.5} />
      }
    </TouchableOpacity>
  );
}

// ── Main screen ──

export default function CardScreen() {
  const { card, transactions, portfolio, refreshCard, refreshAll } = useApp();

  // Reveal state — sensitive data never persisted
  const [revealing, setRevealing] = useState(false);
  const [revealed, setRevealed] = useState(null); // { card_number, card_security_code, expiry_date }
  const [revealError, setRevealError] = useState(null);
  const timerRef = useRef(null);

  // Freeze state
  const [freezing, setFreezing] = useState(false);

  // Pull-to-refresh
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refreshAll();
    setRefreshing(false);
  }, [refreshAll]);

  // Auto-mask after 30s
  const clearRevealed = useCallback(() => {
    setRevealed(null);
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
  }, []);

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  if (!card) return <NoCardPlaceholder onCardReady={refreshCard} />;

  async function handleReveal() {
    if (revealed) { clearRevealed(); return; } // tap again to hide
    setRevealing(true);
    setRevealError(null);
    try {
      const data = await revealCardDetails();
      setRevealed(data);
      timerRef.current = setTimeout(clearRevealed, REVEAL_DURATION);
    } catch (e) {
      setRevealError(e.message);
    } finally {
      setRevealing(false);
    }
  }

  async function handleFreeze() {
    setFreezing(true);
    try {
      await api.freezeCard(!card.frozen);
      refreshCard();
    } catch (e) {
      console.warn('freeze:', e.message);
    } finally {
      setFreezing(false);
    }
  }

  const txList = transactions?.transactions || portfolio?.recentTransactions || [];
  const groups = groupByDate(txList);
  const totalCashback = txList.reduce((sum, tx) => sum + (Number(tx.cashbackValueUSD) || 0), 0);
  const debt = portfolio?.totalDebtUSD ?? 0;
  const available = portfolio?.availableBorrowUSD ?? 0;
  const utilizationPct = debt > 0 ? Math.round((debt / (debt + available)) * 100) : 0;

  const displayNumber = revealed
    ? formatPan(revealed.card_number)
    : `•••• •••• •••• ${card.last4}`;

  const displayExpiry = revealed ? revealed.expiry_date : card.expiry;
  const displayCvv = revealed ? revealed.card_security_code : '•••';

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.muted} />}>

      {/* ── Card visual ── */}
      <LinearGradient
        colors={['#ffffff', '#e2e8f0', '#f8fafc', '#cbd5e1', '#f1f5f9', '#ffffff']}
        locations={[0, 0.25, 0.45, 0.65, 0.85, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.card, card.frozen && styles.cardFrozen]}
      >
        <View style={styles.cardTop}>
          <Text style={styles.cardLabel}>AURA CARD</Text>
          {card.network && <Text style={styles.cardNetwork}>{card.network.toUpperCase()}</Text>}
        </View>

        <View style={styles.cardMiddle}>
          <View style={styles.panRow}>
            <Text style={styles.panText}>{displayNumber}</Text>
            {revealed && <CopyButton value={revealed.card_number} />}
          </View>

          <View style={styles.cardMetaRow}>
            <View style={styles.cardMetaItem}>
              <Text style={styles.cardMetaLabel}>EXP</Text>
              <Text style={styles.cardMetaValue}>{displayExpiry}</Text>
            </View>
            <View style={styles.cardMetaItem}>
              <Text style={styles.cardMetaLabel}>CVV</Text>
              <View style={styles.cvvRow}>
                <Text style={styles.cardMetaValue}>{displayCvv}</Text>
                {revealed && <CopyButton value={revealed.card_security_code} />}
              </View>
            </View>
          </View>
        </View>

        <View style={styles.cardBottom}>
          <View style={styles.meterRow}>
            <View style={[styles.meterTrack, { flex: 1 }]}>
              <LinearGradient
                colors={['#10b981', '#10b981', '#f59e0b', '#ef4444']}
                locations={[0, 0.5, 0.75, 1]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={StyleSheet.absoluteFill}
              />
              <View style={[styles.meterMarker, { left: `${utilizationPct}%` }]} />
            </View>
            <Text style={styles.cardFootnote}>Max LTV 75%</Text>
          </View>
        </View>

        {card.frozen && (
          <View style={styles.frozenOverlay}>
            <Snowflake size={24} color={C.muted} strokeWidth={1.5} />
            <Text style={styles.frozenText}>FROZEN</Text>
          </View>
        )}
      </LinearGradient>

      {/* ── Card actions ── */}
      <View style={styles.actionsRow}>
        <TouchableOpacity style={styles.actionBtn} activeOpacity={0.7} onPress={handleReveal} disabled={revealing}>
          {revealing
            ? <ActivityIndicator size="small" color={C.accent} />
            : <>
                {revealed ? <EyeOff size={16} color={C.accent} strokeWidth={1.5} /> : <Eye size={16} color={C.accent} strokeWidth={1.5} />}
                <Text style={styles.actionBtnText}>{revealed ? 'Hide' : 'Reveal'}</Text>
              </>
          }
        </TouchableOpacity>

        <TouchableOpacity style={styles.actionBtn} activeOpacity={0.7} onPress={handleFreeze} disabled={freezing}>
          {freezing
            ? <ActivityIndicator size="small" color={C.accent} />
            : <>
                <Snowflake size={16} color={card.frozen ? C.red : C.accent} strokeWidth={1.5} />
                <Text style={[styles.actionBtnText, card.frozen && { color: C.red }]}>
                  {card.frozen ? 'Unfreeze' : 'Freeze'}
                </Text>
              </>
          }
        </TouchableOpacity>
      </View>

      {revealError && <Text style={styles.revealError}>{revealError}</Text>}

      {/* ── Balance ── */}
      <View style={styles.balanceRow}>
        <View>
          <Text style={styles.balanceLarge}>
            {fmtUsdParts(available).whole}<Text style={styles.balanceDecimals}>{fmtUsdParts(available).decimals}</Text>
          </Text>
          <Text style={styles.balanceSub}>available to borrow</Text>
        </View>
      </View>

      {/* ── Repay (not implemented) ── */}
      <TouchableOpacity style={[styles.repayBtn, styles.disabledBtn]} activeOpacity={1} disabled>
        <View style={styles.repayLeft}>
          <CornerDownLeft size={16} color={C.muted} strokeWidth={1.5} />
          <Text style={[styles.repayBtnText, { color: C.muted }]}>Repay loan</Text>
        </View>
        <View style={styles.repayRight}>
          <Text style={styles.repayAmount}>{fmtUsd(debt)}</Text>
          <Text style={styles.repayDetail}>coming soon</Text>
        </View>
      </TouchableOpacity>

      {/* ── Cashback Summary ── */}
      <View style={styles.summaryRow}>
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryValue, { color: C.green }]}>{fmtUsd(totalCashback)}</Text>
          <Text style={styles.summaryLabel}>total cashback earned</Text>
        </View>
      </View>

      {/* ── History ── */}
      <View style={styles.historySection}>
        <Text style={styles.sectionLabel}>HISTORY</Text>

        {groups.length === 0 && (
          <Text style={styles.emptyText}>No transactions yet</Text>
        )}

        {groups.map((group, gi) => (
          <View key={group.date} style={gi > 0 && styles.dateGroup}>
            <Text style={styles.dateHeader}>{group.date}</Text>
            {group.items.map((tx, i) => {
              const cashbackToken = tx.cashbackToken;
              const s = cashbackToken ? stock(cashbackToken + 'x') : null;
              const isLast = i === group.items.length - 1 && gi === groups.length - 1;
              return (
                <View key={tx.id} style={[styles.txRow, isLast && styles.txRowLast]}>
                  <View style={styles.txInfo}>
                    <Text style={styles.txName}>{tx.merchant}</Text>
                    <Text style={styles.txMeta}>{tx.time ? `${tx.time} · ` : ''}-{fmtUsd(Math.abs(Number(tx.amount)))}</Text>
                  </View>
                  {cashbackToken && s && (
                    <View style={styles.cashbackPill}>
                      <Image source={s.icon} style={styles.cashbackIcon} />
                      <Text style={styles.cashbackText}>+${Number(tx.cashbackValueUSD || 0).toFixed(2)} {cashbackToken}x</Text>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        ))}
      </View>

    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 40 },

  // Card
  card: { width: '100%', aspectRatio: 1.55, borderRadius: 20, padding: 20, justifyContent: 'space-between', borderWidth: 1, borderColor: 'rgba(255,255,255,0.8)', overflow: 'hidden', marginBottom: 12, shadowColor: '#94a3b8', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.2, shadowRadius: 20 },
  cardFrozen: { opacity: 0.6 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardLabel: { fontSize: 10, fontFamily: 'Inter_500Medium', letterSpacing: 2, color: C.muted },
  cardNetwork: { fontSize: 10, fontFamily: 'Inter_700Bold', letterSpacing: 1.5, color: C.accent },

  cardMiddle: { gap: 12 },
  panRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  panText: { fontSize: 18, fontFamily: 'Inter_600SemiBold', color: C.fg, letterSpacing: 2 },
  cardMetaRow: { flexDirection: 'row', gap: 32 },
  cardMetaItem: { gap: 2 },
  cardMetaLabel: { fontSize: 9, fontFamily: 'Inter_500Medium', letterSpacing: 1.5, color: C.muted },
  cardMetaValue: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: C.fg, letterSpacing: 0.5 },
  cvvRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },

  cardBottom: { gap: 8 },
  meterRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  meterTrack: { height: 6, borderRadius: 3, backgroundColor: 'rgba(148, 163, 184, 0.2)', overflow: 'hidden', position: 'relative' },
  meterMarker: { position: 'absolute', top: -3, width: 3, height: 12, backgroundColor: '#ffffff', borderRadius: 1.5, zIndex: 2, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.2, shadowRadius: 2 },
  cardFootnote: { fontSize: 10, fontFamily: 'Inter_500Medium', color: C.muted, letterSpacing: 0.3 },

  frozenOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(248, 250, 252, 0.6)', justifyContent: 'center', alignItems: 'center', gap: 6, borderRadius: 20 },
  frozenText: { fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 3, color: C.muted },

  // Actions
  actionsRow: { flexDirection: 'row', gap: 10, marginBottom: 24 },
  actionBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, borderRadius: 12, borderWidth: 0.5, borderColor: C.border },
  actionBtnText: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: C.fg },
  revealError: { fontSize: 12, fontFamily: 'Inter_500Medium', color: C.red, textAlign: 'center', marginTop: -16, marginBottom: 16 },

  // Balance
  balanceRow: { marginBottom: 12 },
  balanceLarge: { fontSize: 28, fontFamily: 'Inter_600SemiBold', color: C.fg, letterSpacing: -0.5, lineHeight: 32 },
  balanceDecimals: { fontSize: 16, fontFamily: 'Inter_400Regular', color: C.muted },
  balanceSub: { fontSize: 11, fontFamily: 'Inter_500Medium', color: C.fgLight, marginTop: 2, letterSpacing: 0.3 },

  // Repay
  repayBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 56, borderWidth: 0.5, borderColor: C.border, borderRadius: 12, paddingHorizontal: 16 },
  repayLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  repayRight: { alignItems: 'flex-end' },
  repayBtnText: { fontSize: 14, fontFamily: 'Inter_500Medium', color: C.fg },
  repayAmount: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: C.fg },
  repayDetail: { fontSize: 11, fontFamily: 'Inter_500Medium', color: C.muted, marginTop: 1 },
  disabledBtn: { opacity: 0.5 },

  // Summary
  summaryRow: { flexDirection: 'row', alignItems: 'center', marginTop: 20, paddingVertical: 12, borderTopWidth: 0.5, borderTopColor: C.borderFaint, borderBottomWidth: 0.5, borderBottomColor: C.borderFaint },
  summaryItem: { flex: 1, alignItems: 'center', gap: 2 },
  summaryValue: { fontSize: 18, fontFamily: 'Inter_600SemiBold', color: C.fg, letterSpacing: -0.5 },
  summaryLabel: { fontSize: 11, fontFamily: 'Inter_500Medium', color: C.muted },

  // History
  historySection: { marginTop: 20 },
  sectionLabel: { fontSize: 11, fontFamily: 'Inter_600SemiBold', letterSpacing: 2.5, color: C.accent, marginBottom: 16 },
  emptyText: { fontSize: 13, fontFamily: 'Inter_500Medium', color: C.muted, textAlign: 'center', paddingVertical: 24 },
  dateGroup: { marginTop: 24 },
  dateHeader: { fontSize: 11, fontFamily: 'Inter_500Medium', color: C.muted, marginBottom: 8 },
  txRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: C.borderFaint },
  txRowLast: { borderBottomWidth: 0 },
  txInfo: { flex: 1, gap: 1 },
  txName: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: C.fg },
  txMeta: { fontSize: 11, fontFamily: 'Inter_500Medium', color: C.muted },
  cashbackPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(16, 185, 129, 0.1)', paddingLeft: 4, paddingRight: 8, paddingVertical: 4, borderRadius: 6 },
  cashbackIcon: { width: 20, height: 20, borderRadius: 6 },
  cashbackText: { fontSize: 11, fontFamily: 'Inter_600SemiBold', color: C.green },

  // No-card placeholder
  placeholderWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 40 },
  placeholderIconRing: {
    width: 80, height: 80, borderRadius: 40, borderWidth: 0.5, borderColor: C.border,
    backgroundColor: 'rgba(100, 116, 139, 0.04)', justifyContent: 'center', alignItems: 'center', marginBottom: 24,
  },
  placeholderTitle: { fontSize: 20, fontFamily: 'Inter_700Bold', color: C.fg, marginBottom: 8 },
  placeholderDesc: { fontSize: 14, fontFamily: 'Inter_500Medium', color: C.muted, textAlign: 'center', lineHeight: 20, marginBottom: 32 },
  orderBtn: { height: 52, paddingHorizontal: 40, borderRadius: 12, backgroundColor: C.fg, alignItems: 'center', justifyContent: 'center' },
  orderBtnDisabled: { opacity: 0.6 },
  orderBtnText: { fontSize: 15, fontFamily: 'Inter_600SemiBold', color: '#ffffff' },
  errorText: { fontSize: 13, fontFamily: 'Inter_500Medium', color: C.red, textAlign: 'center', marginBottom: 12 },
});
