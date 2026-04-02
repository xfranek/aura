import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  Image,
  RefreshControl,
  Pressable,
} from 'react-native';
import { useState } from 'react';
import { ScanLine } from 'lucide-react-native';
import { C } from '../theme';
import { useApp } from '../store';
import { stock } from '../stocks';
import PerksScannerModal from '../components/PerksScannerModal';

const STATUS_META = {
  locked: { label: 'Locked', bg: 'rgba(148, 163, 184, 0.12)', fg: C.fgLight },
  tracking: { label: 'Tracking', bg: 'rgba(100, 116, 139, 0.12)', fg: C.accent },
  eligible: { label: 'Eligible', bg: 'rgba(59, 130, 246, 0.12)', fg: '#2563eb' },
  claiming: { label: 'Claiming', bg: 'rgba(245, 158, 11, 0.14)', fg: '#d97706' },
  claimed: { label: 'Claimed', bg: 'rgba(16, 185, 129, 0.12)', fg: C.green },
  revoked: { label: 'Revoked', bg: 'rgba(239, 68, 68, 0.12)', fg: C.red },
  ready_at_checkout: {
    label: 'Ready at checkout',
    bg: 'rgba(16, 185, 129, 0.12)',
    fg: C.green,
  },
};

export default function PerksScreen() {
  const { perks: perksData, refreshPerks } = useApp();
  const [refreshing, setRefreshing] = useState(false);
  const [scannerVisible, setScannerVisible] = useState(false);

  const perksList = [...(perksData?.perks || [])].sort(sortPerks);
  const liveCount = perksList.filter((perk) =>
    ['claimed', 'eligible', 'ready_at_checkout'].includes(perk.autoClaimState),
  ).length;
  const trackingCount = perksList.filter((perk) =>
    ['tracking', 'claiming'].includes(perk.autoClaimState),
  ).length;

  async function onRefresh() {
    setRefreshing(true);
    try {
      await refreshPerks();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.accent} />
        }
      >
        <View style={styles.hero}>
          <View style={styles.heroTopRow}>
            <Text style={styles.heroLabel}>XPERX PERKS</Text>
            <Pressable style={styles.scanButton} onPress={() => setScannerVisible(true)}>
              <ScanLine size={18} color={C.fg} strokeWidth={2} />
              <Text style={styles.scanButtonText}>Scan QR</Text>
            </Pressable>
          </View>
          <View style={styles.heroRow}>
            <View>
              <Text style={styles.heroAmount}>{liveCount}</Text>
              <Text style={styles.heroSub}>live or ready</Text>
            </View>
            <View style={styles.heroRight}>
              <Text style={styles.heroTotal}>{trackingCount}</Text>
              <Text style={styles.heroSub}>tracking</Text>
            </View>
          </View>
        </View>

        {perksData?.syncStatus === 'degraded' && (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>
              Showing last known xPerx data. Pull to refresh when the sync comes back.
            </Text>
          </View>
        )}

        {perksList.map((perk) => (
          <PerkCard key={perk.id} perk={perk} />
        ))}

        {perksList.length === 0 && (
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyText}>
              {perksData ? 'No perks available yet.' : 'Loading xPerx perks...'}
            </Text>
          </View>
        )}
      </ScrollView>

      <PerksScannerModal
        visible={scannerVisible}
        onClose={() => setScannerVisible(false)}
        onVerified={async () => {
          await refreshPerks();
        }}
      />
    </>
  );
}

function PerkCard({ perk }) {
  const symbol = toDisplayStockSymbol(perk.tokenSymbol);
  const stockInfo = stock(symbol);
  const status = STATUS_META[perk.autoClaimState] || STATUS_META.locked;
  const balancePct = Math.max(0, Math.min(100, Math.round(perk.progressPct)));
  const holdingPct = Math.max(0, Math.min(100, Math.round(perk.holdingProgressPct)));
  const balanceLeft = Math.max((perk.requiredBalance || 0) - (perk.currentBalance || 0), 0);

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        {stockInfo.icon ? (
          <Image source={stockInfo.icon} style={styles.brandIcon} />
        ) : (
          <View style={styles.brandFallback}>
            <Text style={styles.brandFallbackText}>{(perk.tokenSymbol || '?').replace(/^x/, '')}</Text>
          </View>
        )}

        <View style={styles.cardInfo}>
          <Text style={styles.brandName}>{perk.name}</Text>
          <Text style={styles.partnerLine}>
            {perk.partnerName} · {perk.benefitType}
            {perk.benefitValue ? ` · ${perk.benefitValue}` : ''}
          </Text>
        </View>

        <View style={[styles.statusChip, { backgroundColor: status.bg }]}>
          <Text style={[styles.statusText, { color: status.fg }]}>{status.label}</Text>
        </View>
      </View>

      <View style={styles.metricGroup}>
        <View style={styles.metricHeader}>
          <Text style={styles.metricLabel}>Balance progress</Text>
          <Text style={styles.metricValue}>
            {formatCount(perk.currentBalance)} / {formatCount(perk.requiredBalance)} {symbol}
          </Text>
        </View>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${balancePct}%` }]} />
        </View>
      </View>

      <View style={styles.metricGroup}>
        <View style={styles.metricHeader}>
          <Text style={styles.metricLabel}>Holding period</Text>
          <Text style={styles.metricValue}>
            {Math.floor(perk.holdingDays || 0)} / {perk.requiredHoldingDays || 0} days
          </Text>
        </View>
        <View style={styles.progressTrackMuted}>
          <View style={[styles.progressFillMuted, { width: `${holdingPct}%` }]} />
        </View>
      </View>

      <View style={styles.footerRow}>
        <Text style={styles.footerCopy}>
          {perk.sourceConfig?.vaultAddress ? 'Wallet + Euler vault counted' : 'Wallet balance counted'}
        </Text>
        <Text style={styles.footerHint}>
          {perk.autoClaimState === 'ready_at_checkout'
            ? 'Applies during checkout'
            : balanceLeft > 0
              ? `${formatCount(balanceLeft)} more needed`
              : perk.requiredHoldingDays > 0 && !perk.holdingPeriodMet
                ? 'Keep holding to unlock'
                : 'Live with xPerx'}
        </Text>
      </View>
    </View>
  );
}

function sortPerks(a, b) {
  return statusRank(a.autoClaimState) - statusRank(b.autoClaimState);
}

function statusRank(state) {
  switch (state) {
    case 'claimed':
      return 0;
    case 'ready_at_checkout':
      return 1;
    case 'eligible':
      return 2;
    case 'claiming':
      return 3;
    case 'tracking':
      return 4;
    case 'revoked':
      return 5;
    default:
      return 6;
  }
}

function toDisplayStockSymbol(tokenSymbol) {
  const base = String(tokenSymbol || '').replace(/^x/, '');
  const normalized = base === 'APPL' ? 'AAPL' : base;
  return normalized.endsWith('x') ? normalized : `${normalized}x`;
}

function formatCount(value) {
  const num = Number(value || 0);
  if (num >= 1000) return num.toFixed(0);
  if (Math.abs(num - Math.round(num)) < 0.01) return String(Math.round(num));
  return num.toFixed(1);
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 40 },

  hero: {
    marginBottom: 24,
    borderBottomWidth: 0.5,
    borderBottomColor: 'rgba(226, 232, 240, 0.6)',
    paddingBottom: 20,
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  heroLabel: {
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
    letterSpacing: 2.5,
    color: C.muted,
  },
  scanButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: 'rgba(226, 232, 240, 0.9)',
  },
  scanButtonText: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    color: C.fg,
  },
  heroRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  heroAmount: {
    fontSize: 48,
    fontFamily: 'Inter_700Bold',
    color: C.fg,
    letterSpacing: -1.5,
    lineHeight: 52,
  },
  heroRight: { alignItems: 'flex-end' },
  heroTotal: {
    fontSize: 18,
    fontFamily: 'Inter_600SemiBold',
    color: C.accent,
    letterSpacing: -0.5,
  },
  heroSub: {
    fontSize: 11,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
    marginTop: 2,
  },

  banner: {
    marginBottom: 14,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: 'rgba(245, 158, 11, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.18)',
  },
  bannerText: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: 'Inter_500Medium',
    color: '#b45309',
  },

  card: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    borderWidth: 0.5,
    borderColor: C.border,
    shadowColor: '#94a3b8',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 3,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  brandIcon: { width: 44, height: 44, borderRadius: 12 },
  brandFallback: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(100, 116, 139, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandFallbackText: {
    fontSize: 11,
    fontFamily: 'Inter_700Bold',
    color: C.accent,
  },
  cardInfo: { flex: 1, gap: 3 },
  brandName: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
    color: C.fg,
  },
  partnerLine: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
  },
  statusChip: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  statusText: {
    fontSize: 11,
    fontFamily: 'Inter_700Bold',
  },

  metricGroup: { marginBottom: 12 },
  metricHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  metricLabel: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    color: C.fgLight,
  },
  metricValue: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    color: C.fg,
  },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: C.green,
  },
  progressTrackMuted: {
    height: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(100, 116, 139, 0.12)',
    overflow: 'hidden',
  },
  progressFillMuted: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: C.accent,
  },

  footerRow: {
    marginTop: 4,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  footerCopy: {
    flex: 1,
    fontSize: 11,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
  },
  footerHint: {
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
    color: C.fgLight,
  },

  emptyWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 40 },
  emptyText: { fontSize: 13, fontFamily: 'Inter_500Medium', color: C.muted },
});
