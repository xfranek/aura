import { StyleSheet, Text, View, ScrollView, Image, TouchableOpacity } from 'react-native';
import { Plus } from 'lucide-react-native';
import { C } from '../theme';
import { useApp } from '../store';
import { fmtUsd, fmtUsdWhole } from '../data';
import { stock } from '../stocks';

export default function PortfolioScreen() {
  const { portfolio } = useApp();

  if (!portfolio) return (
    <View style={styles.center}><Text style={styles.loadingText}>Loading portfolio…</Text></View>
  );

  const {
    totalValueUSD: totalValue = 0,
    totalCollateralValueUSD: collateral = 0,
    totalDebtUSD: debt = 0,
    netBalanceUSD: netBalance = 0,
    availableBorrowUSD: available = 0,
    positions = [],
  } = portfolio;

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>

      {/* ── Hero ── */}
      <View style={styles.hero}>
        <Text style={styles.heroLabel}>PORTFOLIO</Text>
        <View style={styles.heroRow}>
          <Text style={styles.heroAmount}>{fmtUsdWhole(totalValue)}</Text>
        </View>
      </View>

      {/* ── Summary row ── */}
      <View style={styles.summaryRow}>
        <View style={styles.summaryItem}>
          <Text style={styles.summaryValue}>{fmtUsd(netBalance)}</Text>
          <Text style={styles.summaryLabel}>net equity</Text>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryItem}>
          <Text style={styles.summaryValue}>{fmtUsd(debt)}</Text>
          <Text style={styles.summaryLabel}>debt</Text>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryValue, { color: C.green }]}>{fmtUsd(available)}</Text>
          <Text style={styles.summaryLabel}>available</Text>
        </View>
      </View>

      {/* ── Buy xStock (not implemented on backend) ── */}
      <TouchableOpacity style={[styles.buyBtn, styles.disabledBtn]} activeOpacity={1} disabled>
        <Plus size={16} color={C.muted} strokeWidth={1.5} />
        <Text style={[styles.buyBtnText, styles.mutedText]}>Buy xStock · coming soon</Text>
      </TouchableOpacity>

      {/* ── Holdings ── */}
      <View style={styles.holdingsSection}>
        <Text style={styles.sectionLabel}>HOLDINGS</Text>

        {positions.filter(p => p.valueUSD > 0 || (p.walletBalance || 0) > 0 || p.balance > 0).map((pos, i, arr) => {
          const s = stock(pos.token + 'x');
          const isLast = i === arr.length - 1;
          const vault = Number(pos.balance) || 0;
          const wallet = Number(pos.walletBalance) || 0;
          const total = vault + wallet;
          return (
            <View key={pos.token} style={[styles.row, isLast && styles.rowLast]}>
              <Image source={s.icon} style={styles.icon} />
              <View style={styles.info}>
                <Text style={styles.ticker}>{pos.token}x</Text>
                <Text style={styles.detail}>
                  {total.toFixed(2)} shares · ${Number(pos.priceUSD).toFixed(2)}/sh
                </Text>
                {vault > 0 && wallet > 0 && (
                  <Text style={styles.detail}>{vault.toFixed(1)} vault · {wallet.toFixed(1)} wallet</Text>
                )}
              </View>
              <View style={styles.valueBlock}>
                <Text style={styles.value}>{fmtUsd(pos.valueUSD)}</Text>
                <Text style={styles.ltvLabel}>{vault > 0 ? `LTV ${(pos.ltv * 100).toFixed(0)}%` : 'wallet'}</Text>
              </View>
            </View>
          );
        })}
      </View>

    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 40 },

  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { fontSize: 13, fontFamily: 'Inter_500Medium', color: C.muted },

  // Hero
  hero: { marginBottom: 20, borderBottomWidth: 0.5, borderBottomColor: 'rgba(226, 232, 240, 0.6)', paddingBottom: 20 },
  heroLabel: { fontSize: 11, fontFamily: 'Inter_600SemiBold', letterSpacing: 2.5, color: C.muted, marginBottom: 8 },
  heroRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  heroAmount: { fontSize: 48, fontFamily: 'Inter_700Bold', color: C.fg, letterSpacing: -1.5, lineHeight: 52 },

  // Summary
  summaryRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: C.borderFaint, marginBottom: 24 },
  summaryItem: { flex: 1, alignItems: 'center', gap: 2 },
  summaryDivider: { width: 0.5, height: 28, backgroundColor: C.borderFaint },
  summaryValue: { fontSize: 15, fontFamily: 'Inter_600SemiBold', color: C.fg, letterSpacing: -0.3 },
  summaryLabel: { fontSize: 11, fontFamily: 'Inter_500Medium', color: C.muted },

  // Buy
  buyBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, borderRadius: 12, borderWidth: 0.5, borderColor: C.border, marginBottom: 24 },
  buyBtnText: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: C.fg },
  disabledBtn: { opacity: 0.5 },
  mutedText: { color: C.muted },

  // Holdings
  holdingsSection: {},
  sectionLabel: { fontSize: 11, fontFamily: 'Inter_600SemiBold', letterSpacing: 2.5, color: C.accent, marginBottom: 16 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 0.5, borderBottomColor: C.borderFaint, gap: 12 },
  rowLast: { borderBottomWidth: 0 },
  icon: { width: 40, height: 40, borderRadius: 12, flexShrink: 0, backgroundColor: 'rgba(255,255,255,0.05)' },
  info: { flex: 1, gap: 2 },
  ticker: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: C.fg },
  detail: { fontSize: 11, fontFamily: 'Inter_500Medium', color: C.muted },
  valueBlock: { alignItems: 'flex-end', gap: 2 },
  value: { fontSize: 14, fontFamily: 'Inter_500Medium', color: C.fg },
  ltvLabel: { fontSize: 11, fontFamily: 'Inter_500Medium', color: C.muted },
});
