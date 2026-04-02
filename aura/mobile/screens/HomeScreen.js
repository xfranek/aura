import { useState, useCallback, useEffect, useRef } from 'react';
import { StyleSheet, Text, View, ScrollView, TouchableOpacity, RefreshControl, ActivityIndicator, Animated } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Bell, Eye, EyeOff, Lock, Settings, ArrowUp, CreditCard } from 'lucide-react-native';
import { C } from '../theme';
import { useApp } from '../store';
import { api } from '../api';
import { fmtUsd, fmtUsdParts } from '../data';
import { stock } from '../stocks';

function TxIcon({ merchant }) {
  const colors = {
    'Amazon': '#FF9900',
    'Apple': '#0071E3',
    'Netflix': '#E50914',
    'Spotify': '#1DB954',
    'Tesla': '#CC0000',
    'Coca-Cola': '#F40009',
    'McDonald\'s': '#FFC72C',
    'Starbucks': '#006241',
    'Uber': '#000000',
    'Walmart': '#0071CE',
  };
  const bg = colors[merchant] || '#64748b';
  const letter = (merchant || '?')[0].toUpperCase();

  return (
    <View style={[styles.txIcon, { backgroundColor: bg }]}>
      <Text style={styles.txIconText}>{letter}</Text>
    </View>
  );
}

const CARD_STEP_LABELS = {
  idle:          { title: 'Get your Aura Card', desc: 'Spend against your portfolio' },
  creating:      { title: 'Creating card...', desc: 'Setting up your account' },
  verifying:     { title: 'Verifying...', desc: 'Just a few seconds' },
  provisioning:  { title: 'Almost there...', desc: 'Issuing your card' },
};

function CardVisual({ card, onCardReady }) {
  const [step, setStep] = useState('idle');
  const [error, setError] = useState(null);
  const pollRef = useRef(null);

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  async function handleCreate() {
    setStep('creating');
    setError(null);
    try {
      const res = await api.createCard();
      if (res.status === 'provisioned') { onCardReady(); return; }
      setStep('verifying');
      pollRef.current = setInterval(async () => {
        try {
          const s = await api.cardStatus();
          if (s.status === 'provisioned') { clearInterval(pollRef.current); onCardReady(); return; }
          if (s.status === 'approved') {
            clearInterval(pollRef.current);
            setStep('provisioning');
            await api.provisionCard();
            onCardReady();
          }
        } catch (e) {
          clearInterval(pollRef.current);
          setError(e.message);
          setStep('idle');
        }
      }, 3000);
    } catch (e) {
      setError(e.message);
      setStep('idle');
    }
  }

  // Card exists — show the real card
  if (card) {
    return (
      <View>
        <LinearGradient
          colors={['#ffffff', '#e2e8f0', '#f8fafc', '#cbd5e1', '#f1f5f9', '#ffffff']}
          locations={[0, 0.25, 0.45, 0.65, 0.85, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.card}
        >
          <View style={styles.chipWrap}>
            <View style={styles.chip}>
              <LinearGradient
                colors={['#e8e4e0', '#ccc8c2', '#dedad4', '#bfbab4', '#d5d0ca']}
                locations={[0, 0.25, 0.5, 0.75, 1]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.chipInner}
              >
                <View style={styles.chipLineH} />
                <View style={styles.chipLineV} />
                <View style={[styles.chipPad, styles.chipPadTL]} />
                <View style={[styles.chipPad, styles.chipPadTR]} />
                <View style={[styles.chipPad, styles.chipPadBL]} />
                <View style={[styles.chipPad, styles.chipPadBR]} />
              </LinearGradient>
            </View>
          </View>
          <Text style={styles.cardLast4Text}>•••• {card.last4}</Text>
        </LinearGradient>
      </View>
    );
  }

  // No card — show placeholder on the card shape
  const busy = step !== 'idle';
  const { title, desc } = CARD_STEP_LABELS[step];

  return (
    <TouchableOpacity activeOpacity={busy ? 1 : 0.85} onPress={busy ? undefined : handleCreate} disabled={busy}>
      <LinearGradient
        colors={['#ffffff', '#e2e8f0', '#f8fafc', '#cbd5e1', '#f1f5f9', '#ffffff']}
        locations={[0, 0.25, 0.45, 0.65, 0.85, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.card}
      >
        <View style={styles.cardPlaceholder}>
          {busy
            ? <ActivityIndicator size="small" color={C.accent} />
            : <CreditCard size={24} color={C.accentLight} strokeWidth={1.2} />
          }
          <View style={styles.cardPlaceholderText}>
            <Text style={styles.cardPlaceholderTitle}>{title}</Text>
            <Text style={styles.cardPlaceholderDesc}>{desc}</Text>
          </View>
        </View>
        {error && <Text style={styles.cardErrorText}>{error}</Text>}
      </LinearGradient>
    </TouchableOpacity>
  );
}

// ── Card reveal (mock fallback for Expo Go) ──

const MOCK_CARD = {
  card_number: '4289 1234 5678 9012',
  card_security_code: '847',
  expiry_date: '09/28',
};

async function tryRevealCard() {
  try {
    const Crypto = require('expo-crypto');
    const randomBytes = Crypto.getRandomBytes(32);
    const clientSecret = Array.from(randomBytes, b => b.toString(16).padStart(2, '0')).join('');
    const clientTimestamp = Math.floor(Date.now() / 1000);

    const encoder = new TextEncoder();
    const keyData = encoder.encode(clientSecret);
    const messageData = encoder.encode(`nonce:${clientTimestamp}`);
    const cryptoKey = await crypto.subtle.importKey(
      'raw', keyData, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
    );
    const signature = await crypto.subtle.sign('HMAC', cryptoKey, messageData);
    const clientNonce = btoa(String.fromCharCode(...new Uint8Array(signature)));

    const { ephemeral_key } = await api.ephemeralKey(clientNonce);
    const url = `https://cards-pci.sandbox.bridge.xyz/v0/card_details/?secret=${encodeURIComponent(clientSecret)}&timestamp=${clientTimestamp}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${ephemeral_key}` } });
    if (!res.ok) throw new Error(`Bridge PCI ${res.status}`);
    return await res.json();
  } catch {
    return MOCK_CARD;
  }
}

function formatPan(pan) {
  if (!pan) return '';
  // Already formatted
  if (pan.includes(' ')) return pan;
  return pan.replace(/(.{4})/g, '$1 ').trim();
}

// ── Card back (revealed details) ──

function CardBack({ revealed, card }) {
  return (
    <LinearGradient
      colors={['#f1f5f9', '#cbd5e1', '#e2e8f0', '#f8fafc', '#e2e8f0', '#f1f5f9']}
      locations={[0, 0.2, 0.4, 0.6, 0.8, 1]}
      start={{ x: 1, y: 1 }}
      end={{ x: 0, y: 0 }}
      style={[styles.card, styles.cardBack]}
    >
      {/* Magnetic stripe */}
      <View style={styles.magStripe} />

      <View style={styles.backContent}>
        <View style={styles.backField}>
          <Text style={styles.backLabel}>CARD NUMBER</Text>
          <Text style={styles.backValue}>{formatPan(revealed.card_number)}</Text>
        </View>
        <View style={styles.backMetaRow}>
          <View style={styles.backField}>
            <Text style={styles.backLabel}>EXPIRES</Text>
            <Text style={styles.backValue}>{revealed.expiry_date}</Text>
          </View>
          <View style={styles.backField}>
            <Text style={styles.backLabel}>CVV</Text>
            <Text style={styles.backValue}>{revealed.card_security_code}</Text>
          </View>
        </View>
      </View>

      <Text style={styles.backFooter}>{card?.network?.toUpperCase() || 'VISA'}</Text>
    </LinearGradient>
  );
}

export default function HomeScreen() {
  const { portfolio, transactions, card, refreshAll, refreshCard } = useApp();
  const [refreshing, setRefreshing] = useState(false);
  const [revealed, setRevealed] = useState(null);
  const [revealing, setRevealing] = useState(false);
  const flipAnim = useRef(new Animated.Value(0)).current;
  const timerRef = useRef(null);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refreshAll();
    setRefreshing(false);
  }, [refreshAll]);

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  const flipTo = useCallback((toValue) => {
    Animated.spring(flipAnim, {
      toValue,
      friction: 8,
      tension: 60,
      useNativeDriver: true,
    }).start();
  }, [flipAnim]);

  const handleDetails = useCallback(async () => {
    if (revealed) {
      // Flip back to front
      flipTo(0);
      setTimeout(() => setRevealed(null), 300);
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
      return;
    }
    if (!card) return;
    setRevealing(true);
    try {
      const data = await tryRevealCard();
      setRevealed(data);
      flipTo(1);
      timerRef.current = setTimeout(() => {
        flipTo(0);
        setTimeout(() => setRevealed(null), 300);
      }, 30_000);
    } finally {
      setRevealing(false);
    }
  }, [revealed, card, flipTo]);

  // Animated interpolations for flip
  const frontRotate = flipAnim.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: ['0deg', '90deg', '90deg'],
  });
  const backRotate = flipAnim.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: ['-90deg', '-90deg', '0deg'],
  });
  const frontOpacity = flipAnim.interpolate({
    inputRange: [0, 0.49, 0.5],
    outputRange: [1, 1, 0],
  });
  const backOpacity = flipAnim.interpolate({
    inputRange: [0, 0.5, 0.51],
    outputRange: [0, 0, 1],
  });

  if (!portfolio) return (
    <View style={styles.center}><Text style={styles.loadingText}>Loading...</Text></View>
  );

  const {
    totalValueUSD: totalValue = 0,
    totalDebtUSD: debt = 0,
    availableBorrowUSD: available = 0,
  } = portfolio;

  const { whole, decimals } = fmtUsdParts(available);

  // Recent transactions
  const recentTxs = (transactions?.transactions || transactions || []).slice(0, 5);

  // Total cashback this month
  const cashbackTotal = recentTxs.reduce((sum, tx) => sum + (Number(tx.cashbackValueUSD) || 0), 0);
  const cashbackCount = recentTxs.filter(tx => tx.cashbackToken).length;

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.muted} />}>

      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.balanceLabel}>Card spending power</Text>
          <Text style={styles.balanceAmount}>
            {whole}<Text style={styles.balanceDecimals}>{decimals}</Text>
          </Text>
        </View>
        <TouchableOpacity style={styles.iconBtn} activeOpacity={0.6}>
          <Bell size={18} color={C.fg} strokeWidth={1.5} />
        </TouchableOpacity>
      </View>

      {/* Virtual Card — flip container */}
      <View style={styles.cardContainer}>
        <Animated.View style={[styles.cardFace, { transform: [{ perspective: 1000 }, { rotateY: frontRotate }], opacity: frontOpacity }]}>
          <CardVisual card={card} onCardReady={refreshCard} />
        </Animated.View>
        <Animated.View style={[styles.cardFace, styles.cardFaceBack, { transform: [{ perspective: 1000 }, { rotateY: backRotate }], opacity: backOpacity }]}>
          {revealed && <CardBack revealed={revealed} card={card} />}
        </Animated.View>
      </View>

      {/* Quick Actions */}
      <View style={styles.quickActions}>
        <TouchableOpacity style={styles.actionBtn} activeOpacity={0.6} onPress={handleDetails} disabled={revealing}>
          {revealing
            ? <ActivityIndicator size="small" color={C.fg} />
            : revealed
              ? <EyeOff size={20} color={C.fg} strokeWidth={1.5} />
              : <Eye size={20} color={C.fg} strokeWidth={1.5} />
          }
          <Text style={styles.actionLabel}>{revealed ? 'Hide' : 'Details'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.actionBtn} activeOpacity={0.6}>
          <Lock size={20} color={C.fg} strokeWidth={1.5} />
          <Text style={styles.actionLabel}>Freeze</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.actionBtn} activeOpacity={0.6}>
          <Settings size={20} color={C.fg} strokeWidth={1.5} />
          <Text style={styles.actionLabel}>Settings</Text>
        </TouchableOpacity>
      </View>

      {/* Recent Transactions */}
      <Text style={styles.sectionLabel}>Recent</Text>
      <View style={styles.txList}>
        {recentTxs.length > 0 ? recentTxs.map((tx, i) => {
          const cashbackAmt = Number(tx.cashbackAmount) || 0;
          const txAmount = Number(tx.amount) || Number(tx.amountUsd) || 0;
          const isLast = i === recentTxs.length - 1;

          return (
            <View key={tx.id || i} style={[styles.txItem, isLast && styles.txItemLast]}>
              <View style={styles.txLeft}>
                <TxIcon merchant={tx.merchant} />
                <View>
                  <Text style={styles.txMerchant}>{tx.merchant}</Text>
                  <Text style={styles.txDate}>
                    {tx.timestamp ? new Date(tx.timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''}
                  </Text>
                </View>
              </View>
              <View style={styles.txRight}>
                <Text style={styles.txAmount}>
                  {txAmount < 0 ? '-' : ''}{fmtUsd(Math.abs(txAmount))}
                </Text>
                {cashbackAmt > 0 && tx.cashbackToken && (
                  <Text style={styles.txCashback}>
                    +{cashbackAmt.toFixed(3)} ${tx.cashbackToken}x
                  </Text>
                )}
              </View>
            </View>
          );
        }) : (
          <View style={styles.emptyTx}>
            <Text style={styles.emptyTxText}>No transactions yet</Text>
          </View>
        )}
      </View>

      {/* Cashback Summary */}
      {cashbackTotal > 0 && (
        <View style={styles.cashbackCard}>
          <View style={styles.cbIcon}>
            <ArrowUp size={16} color={C.green} strokeWidth={1.5} />
          </View>
          <View style={styles.cbContent}>
            <Text style={styles.cbTitle}>Stock cashback this month</Text>
            <Text style={styles.cbSub}>Across {cashbackCount} brand{cashbackCount !== 1 ? 's' : ''}</Text>
          </View>
          <Text style={styles.cbAmount}>+{fmtUsd(cashbackTotal)}</Text>
        </View>
      )}

    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#ffffff' },
  content: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 40 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { fontSize: 13, fontFamily: 'Inter_500Medium', color: C.muted },

  // Header
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 32,
  },
  balanceLabel: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
    marginBottom: 4,
  },
  balanceAmount: {
    fontSize: 32,
    fontFamily: 'Inter_400Regular',
    color: C.fg,
    letterSpacing: -0.03 * 32,
    lineHeight: 36,
  },
  balanceDecimals: {
    fontSize: 20,
    color: C.muted,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 0.5,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Card
  card: {
    width: '100%',
    aspectRatio: 1.55,
    borderRadius: 20,
    padding: 20,
    justifyContent: 'space-between',
    marginBottom: 24,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.8)',
    shadowColor: '#94a3b8',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 5,
  },
  chipWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingLeft: 16,
  },
  chip: {
    width: 50,
    height: 38,
    borderRadius: 7,
    overflow: 'hidden',
    borderWidth: 0.5,
    borderColor: 'rgba(180, 180, 175, 0.5)',
  },
  chipInner: {
    flex: 1,
    position: 'relative',
  },
  chipLineH: {
    position: 'absolute',
    top: '50%',
    left: 0,
    right: 0,
    height: 0.5,
    backgroundColor: 'rgba(148, 163, 184, 0.4)',
  },
  chipLineV: {
    position: 'absolute',
    left: '50%',
    top: 5,
    bottom: 5,
    width: 0.5,
    backgroundColor: 'rgba(148, 163, 184, 0.4)',
  },
  chipPad: {
    position: 'absolute',
    width: 10,
    height: 7,
    borderRadius: 1.5,
    borderWidth: 0.5,
    borderColor: 'rgba(148, 163, 184, 0.3)',
  },
  chipPadTL: { top: 5, left: 7 },
  chipPadTR: { top: 5, right: 7 },
  chipPadBL: { bottom: 5, left: 7 },
  chipPadBR: { bottom: 5, right: 7 },
  cardLast4Text: {
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
    color: C.accentLight,
    letterSpacing: 1.5,
  },
  cardContainer: {
    marginBottom: 24,
  },
  cardFace: {
    backfaceVisibility: 'hidden',
  },
  cardFaceBack: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  cardBack: {
    marginBottom: 0,
  },
  magStripe: {
    height: 36,
    backgroundColor: 'rgba(30, 41, 59, 0.25)',
    marginHorizontal: -20,
    marginTop: 8,
  },
  backContent: {
    flex: 1,
    justifyContent: 'center',
    gap: 20,
    paddingHorizontal: 16,
  },
  backField: {
    gap: 4,
  },
  backLabel: {
    fontSize: 9,
    fontFamily: 'Inter_500Medium',
    letterSpacing: 1.5,
    color: C.muted,
  },
  backValue: {
    fontSize: 18,
    fontFamily: 'Inter_600SemiBold',
    color: C.fg,
    letterSpacing: 2,
  },
  backMetaRow: {
    flexDirection: 'row',
    gap: 40,
  },
  backFooter: {
    fontSize: 10,
    fontFamily: 'Inter_700Bold',
    letterSpacing: 1.5,
    color: C.accent,
    textAlign: 'right',
  },
  cardPlaceholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  cardPlaceholderText: {
    alignItems: 'center',
    gap: 2,
  },
  cardPlaceholderTitle: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
    color: C.accent,
  },
  cardPlaceholderDesc: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
  },
  cardErrorText: {
    fontSize: 11,
    fontFamily: 'Inter_500Medium',
    color: C.red,
    textAlign: 'center',
  },

  // Quick Actions
  quickActions: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 32,
  },
  actionBtn: {
    flex: 1,
    backgroundColor: '#F5F5F5',
    borderWidth: 0.5,
    borderColor: C.border,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 8,
  },
  actionLabel: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
  },

  // Section
  sectionLabel: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
    marginBottom: 16,
  },

  // Transactions
  txList: {
    borderTopWidth: 0.5,
    borderTopColor: C.border,
  },
  txItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
    borderBottomWidth: 0.5,
    borderBottomColor: C.border,
  },
  txItemLast: { borderBottomWidth: 0 },
  txLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  txIcon: {
    width: 42,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txIconText: {
    fontSize: 18,
    fontFamily: 'Inter_600SemiBold',
    color: '#ffffff',
  },
  txMerchant: {
    fontSize: 14,
    fontFamily: 'Inter_500Medium',
    color: C.fg,
  },
  txDate: {
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
    color: C.muted,
    marginTop: 2,
  },
  txRight: { alignItems: 'flex-end' },
  txAmount: {
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    color: C.fg,
    marginBottom: 2,
  },
  txCashback: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    color: C.green,
  },
  emptyTx: {
    paddingVertical: 32,
    alignItems: 'center',
  },
  emptyTxText: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
  },

  // Cashback Summary
  cashbackCard: {
    marginTop: 32,
    padding: 16,
    borderRadius: 12,
    borderWidth: 0.5,
    borderColor: C.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  cbIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cbContent: { flex: 1 },
  cbTitle: {
    fontSize: 14,
    fontFamily: 'Inter_500Medium',
    color: C.fg,
  },
  cbSub: {
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
    color: C.muted,
    marginTop: 2,
  },
  cbAmount: {
    fontSize: 14,
    fontFamily: 'Inter_500Medium',
    color: C.green,
  },
});
