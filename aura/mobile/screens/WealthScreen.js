import { useState, useCallback } from 'react';
import { StyleSheet, Text, View, ScrollView, Image, RefreshControl, TouchableOpacity } from 'react-native';
import { Shield, TrendingUp, DollarSign, Plus, ArrowRightLeft, CornerDownLeft } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Circle as SvgCircle, G } from 'react-native-svg';
import { C } from '../theme';
import { useApp } from '../store';
import { fmtUsd, fmtUsdParts } from '../data';
import { stock } from '../stocks';
import DepositDrawer from '../components/DepositDrawer';
import BuyDrawer from '../components/BuyDrawer';
import AssetDetailDrawer from '../components/AssetDetailDrawer';

function HoldingRow({ pos, isLast, onPress }) {
  const s = stock(pos.token + 'x');
  const vault = Number(pos.balance) || 0;
  const wallet = Number(pos.walletBalance) || 0;
  const total = vault + wallet;
  const price = Number(pos.priceUSD) || 0;
  const gainPct = Number(pos.gainPct) || 0;
  const isPositive = gainPct >= 0;

  return (
    <TouchableOpacity style={[styles.row, isLast && styles.rowLast]} activeOpacity={0.6} onPress={onPress}>
      <Image source={s.icon} style={styles.icon} />
      <View style={styles.info}>
        <Text style={styles.ticker}>{pos.token}x</Text>
        <Text style={styles.detail}>
          {total.toFixed(2)} shares · ${price.toFixed(2)}
        </Text>
      </View>
      <View style={styles.valueBlock}>
        <Text style={styles.value}>{fmtUsd(pos.valueUSD)}</Text>
        {gainPct !== 0 && (
          <Text style={[styles.gain, { color: isPositive ? C.green : C.red }]}>
            {isPositive ? '+' : ''}{gainPct.toFixed(1)}%
          </Text>
        )}
      </View>
    </TouchableOpacity>
  );
}

function EmptyVaultIllustration() {
  return (
    <View style={styles.illustrationWrap}>
      <View style={{ width: 150, height: 130, position: 'relative' }}>
        {/* Vault body (back) */}
        <View style={{
          position: 'absolute', right: 15, top: 5,
          width: 85, height: 100, borderRadius: 6,
          borderWidth: 1.5, borderColor: '#94a3b8',
          backgroundColor: '#dde3ea',
        }}>
          {/* Shelves */}
          <View style={{ position: 'absolute', top: '33%', left: 6, right: 6, height: 1, backgroundColor: '#94a3b8', opacity: 0.35 }} />
          <View style={{ position: 'absolute', top: '66%', left: 6, right: 6, height: 1, backgroundColor: '#94a3b8', opacity: 0.35 }} />

          {/* Cobweb top-right */}
          <Svg style={{ position: 'absolute', top: 2, right: 2, opacity: 0.35 }} width={30} height={30} viewBox="0 0 30 30">
            <Path d="M30 0 Q18 2 0 0" stroke="#64748b" fill="none" strokeWidth={0.6} />
            <Path d="M30 0 Q28 12 30 30" stroke="#64748b" fill="none" strokeWidth={0.6} />
            <Path d="M30 0 Q20 10 10 20" stroke="#64748b" fill="none" strokeWidth={0.4} />
          </Svg>

          {/* Cobweb bottom-left */}
          <Svg style={{ position: 'absolute', bottom: 2, left: 2, opacity: 0.25 }} width={25} height={25} viewBox="0 0 25 25">
            <Path d="M0 25 Q8 22 25 25" stroke="#64748b" fill="none" strokeWidth={0.5} />
            <Path d="M0 25 Q2 15 0 0" stroke="#64748b" fill="none" strokeWidth={0.5} />
            <Path d="M0 25 Q10 18 18 8" stroke="#64748b" fill="none" strokeWidth={0.3} />
          </Svg>

          {/* Moth */}
          <Svg style={{ position: 'absolute', top: '38%', left: '35%', opacity: 0.2 }} width={10} height={8} viewBox="0 0 10 8">
            <Path d="M5 4 L2 1 Q0 0 1 3 Z" fill="#94a3b8" />
            <Path d="M5 4 L8 1 Q10 0 9 3 Z" fill="#94a3b8" />
            <SvgCircle cx={5} cy={4} r={1} fill="#94a3b8" />
          </Svg>
        </View>

        {/* Vault door (open, with real perspective transform) */}
        <View style={{
          position: 'absolute', left: 8, top: 5,
          width: 58, height: 100, borderRadius: 6,
          borderWidth: 1.5, borderColor: '#64748b',
          backgroundColor: '#8494a7',
          transform: [{ perspective: 180 }, { rotateY: '25deg' }],
          transformOrigin: 'left center',
        }}>
          {/* Handle */}
          <View style={{
            position: 'absolute', right: 8, top: '50%', marginTop: -9,
            width: 18, height: 18, borderRadius: 9,
            borderWidth: 2, borderColor: '#475569',
            backgroundColor: '#cbd5e1',
          }} />
          {/* Lock lines */}
          <View style={{ position: 'absolute', left: 10, top: '40%', width: 14, height: 1.5, backgroundColor: '#475569', borderRadius: 1 }} />
          <View style={{ position: 'absolute', left: 10, top: '50%', width: 14, height: 1.5, backgroundColor: '#475569', borderRadius: 1 }} />
          <View style={{ position: 'absolute', left: 10, top: '60%', width: 14, height: 1.5, backgroundColor: '#475569', borderRadius: 1 }} />
        </View>

        {/* Dust motes */}
        <View style={{ position: 'absolute', top: 20, left: 80, width: 2, height: 2, borderRadius: 1, backgroundColor: '#cbd5e1', opacity: 0.5 }} />
        <View style={{ position: 'absolute', top: 50, left: 95, width: 3, height: 3, borderRadius: 1.5, backgroundColor: '#cbd5e1', opacity: 0.3 }} />
        <View style={{ position: 'absolute', top: 85, left: 75, width: 2, height: 2, borderRadius: 1, backgroundColor: '#cbd5e1', opacity: 0.4 }} />
      </View>
    </View>
  );
}

function SectionPanel({ icon, label, amount, children }) {
  return (
    <View style={styles.panel}>
      <View style={styles.panelHeader}>
        <View style={styles.panelTitleRow}>
          {icon}
          <Text style={styles.panelLabel}>{label}</Text>
        </View>
        <Text style={styles.panelAmount}>{amount}</Text>
      </View>
      {children}
    </View>
  );
}

function LoanPanel({ debt, available, collateral }) {
  const maxLtv = 75;
  const ltv = collateral > 0 ? (debt / collateral) * 100 : 0;
  const markerPct = Math.min((ltv / maxLtv) * 100, 100);

  const isHealthy = ltv < 40;
  const isWarning = ltv >= 40 && ltv < 60;
  const statusLabel = isHealthy ? 'Healthy Margin' : isWarning ? 'Moderate' : 'At Risk';
  const statusColor = isHealthy ? C.green : isWarning ? '#FF9500' : C.red;

  // Estimated interest (4% APR on debt, accrued daily)
  const apr = 4;
  const dailyRate = apr / 100 / 365;
  const accruedEstimate = debt * dailyRate * 30; // ~1 month estimate

  return (
    <View style={styles.loanPanel}>
      {/* Balance + Status */}
      <View style={styles.loanTop}>
        <Text style={styles.loanLabel}>Borrowed</Text>
        <Text style={styles.loanAmount}>{fmtUsd(debt)}</Text>
        {debt > 0 && (
          <View style={[styles.loanPill, { backgroundColor: statusColor + '18', borderColor: statusColor + '30' }]}>
            <Text style={[styles.loanPillText, { color: statusColor }]}>{statusLabel}</Text>
          </View>
        )}
      </View>

      {/* LTV Meter */}
      <View style={styles.loanMeterWrap}>
        <View style={styles.loanMeterTrack}>
          <LinearGradient
            colors={[C.green, C.green, '#FF9500', C.red]}
            locations={[0, 0.5, 0.75, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.loanMarker, { left: `${markerPct}%` }]} />
        </View>
        <View style={styles.loanMeterLabels}>
          <Text style={styles.loanMeterLabel}>0% LTV</Text>
          <Text style={styles.loanMeterLabel}>Margin Call {maxLtv}%</Text>
        </View>
      </View>

      {/* Stats */}
      <View style={styles.loanStats}>
        <View style={styles.loanStatRow}>
          <Text style={styles.loanStatLabel}>Interest Rate</Text>
          <Text style={styles.loanStatValue}>{apr}% <Text style={styles.loanStatUnit}>APR</Text></Text>
        </View>
        <View style={styles.loanStatRow}>
          <Text style={styles.loanStatLabel}>Accrued Interest</Text>
          <Text style={styles.loanStatValue}>{fmtUsd(accruedEstimate)}</Text>
        </View>
        <View style={styles.loanStatRow}>
          <Text style={styles.loanStatLabel}>Available to Borrow</Text>
          <Text style={[styles.loanStatValue, { color: C.green }]}>{fmtUsd(available)}</Text>
        </View>
      </View>

      {/* Buttons */}
      <View style={styles.loanButtons}>
        <TouchableOpacity style={styles.loanBtnPrimary} activeOpacity={0.7}>
          <CornerDownLeft size={18} color="#ffffff" strokeWidth={1.5} />
          <Text style={styles.loanBtnPrimaryText}>Repay Loan</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function WealthScreen() {
  const { portfolio, refreshAll } = useApp();
  const [refreshing, setRefreshing] = useState(false);
  const [depositVisible, setDepositVisible] = useState(false);
  const [buyVisible, setBuyVisible] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState(null);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refreshAll();
    setRefreshing(false);
  }, [refreshAll]);

  const handleDeposit = useCallback(async (amount) => {
    // TODO: wire to backend deposit endpoint
    await refreshAll();
  }, [refreshAll]);

  if (!portfolio) return (
    <View style={styles.center}><Text style={styles.loadingText}>Loading wealth...</Text></View>
  );

  const { positions = [], totalValueUSD = 0, totalDebtUSD = 0, availableBorrowUSD = 0, totalCollateralValueUSD = 0 } = portfolio;
  const { whole, decimals } = fmtUsdParts(totalValueUSD);

  const vaultPositions = positions.filter(p => (Number(p.balance) || 0) > 0);
  const walletPositions = positions.filter(p => (Number(p.balance) || 0) === 0 && (Number(p.walletBalance) || 0) > 0);
  const vaultTotal = vaultPositions.reduce((s, p) => s + (p.vaultValueUSD || 0), 0);
  const cashBalance = Number(portfolio.cashBalance) || 0;
  const stocksTotal = walletPositions.reduce((s, p) => s + (p.walletValueUSD || p.valueUSD || 0), 0);

  const isEmpty = vaultPositions.length === 0;
  const hasCash = cashBalance > 0;
  const hasStocks = walletPositions.length > 0;

  return (
    <>
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.muted} />}>

      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.balanceLabel}>Wealth</Text>
        <Text style={styles.balanceAmount}>
          {whole}<Text style={styles.balanceDecimals}>{decimals}</Text>
        </Text>
      </View>

      {/* Action buttons */}
      <View style={styles.actionRow}>
        <TouchableOpacity style={styles.actionButton} activeOpacity={0.7} onPress={() => setDepositVisible(true)}>
          <Plus size={18} color="#ffffff" strokeWidth={2} />
          <Text style={styles.actionButtonText}>Deposit</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.actionButtonOutline} activeOpacity={0.7} onPress={() => setBuyVisible(true)}>
          <ArrowRightLeft size={16} color={C.fg} strokeWidth={1.5} />
          <Text style={styles.actionButtonOutlineText}>Buy Stock</Text>
        </TouchableOpacity>
      </View>

      {/* Loan */}
      <LoanPanel debt={totalDebtUSD} available={availableBorrowUSD} collateral={totalCollateralValueUSD} />

      {/* Vault */}
      <SectionPanel
        icon={<Shield size={14} color={C.accent} strokeWidth={1.5} />}
        label="VAULT"
        amount={fmtUsd(vaultTotal)}
      >
        {isEmpty ? (
          <View style={styles.emptyVault}>
            <EmptyVaultIllustration />
            <Text style={styles.emptyTitle}>Your vault is empty</Text>
            <Text style={styles.emptySubtitle}>
              Deposit collateral to power your{'\n'}credit line and earn perks
            </Text>
          </View>
        ) : (
          vaultPositions.map((pos, i) => (
            <HoldingRow key={pos.token} pos={pos} isLast={i === vaultPositions.length - 1} onPress={() => setSelectedAsset(pos)} />
          ))
        )}
      </SectionPanel>

      {/* Cash */}
      <SectionPanel
        icon={<DollarSign size={14} color={C.accent} strokeWidth={1.5} />}
        label="CASH"
        amount={hasCash ? fmtUsd(cashBalance) : '$0'}
      >
        {hasCash ? (
          <TouchableOpacity style={[styles.row, styles.rowLast]} activeOpacity={0.6}
            onPress={() => setSelectedAsset({ type: 'cash', cashBalance })}>
            <View style={styles.cashIcon}>
              <DollarSign size={18} color={C.accent} strokeWidth={1.5} />
            </View>
            <View style={styles.info}>
              <Text style={styles.ticker}>USD</Text>
              <Text style={styles.detail}>US Dollar</Text>
            </View>
            <View style={styles.valueBlock}>
              <Text style={styles.value}>{fmtUsd(cashBalance)}</Text>
            </View>
          </TouchableOpacity>
        ) : (
          <View style={styles.emptyCta}>
            <TouchableOpacity style={styles.ctaButton} activeOpacity={0.7} onPress={() => setDepositVisible(true)}>
              <Svg width={14} height={14} viewBox="0 0 24 24" fill="white">
                <Path d="M17.05 20.28c-.98.95-2.05-.2-3.08-.2-1.06 0-2.25 1.18-3.18.2C7.6 16.93 3.5 12.35 5.67 7.92c.9-1.83 2.7-2.96 4.58-2.96 1.2 0 2.38.62 3.08.62.67 0 2.04-.77 3.44-.65 1.86.08 3.18 1.02 3.97 2.55-3.6 2.1-2.7 6.73.62 8.03-.7 1.73-1.06 2.5-2.31 4.77zM15.1 2c.1 1.56-.47 3.1-1.3 4.2-.87 1.13-2.3 2-3.7 1.92-.15-1.5.5-3.07 1.36-4.12C12.36 2.87 13.87 2.1 15.1 2z" />
              </Svg>
              <Text style={styles.ctaText}>Add with Apple Pay</Text>
            </TouchableOpacity>
          </View>
        )}
      </SectionPanel>

      {/* Stocks */}
      <SectionPanel
        icon={<TrendingUp size={14} color={C.accent} strokeWidth={1.5} />}
        label="STOCKS"
        amount={hasStocks ? fmtUsd(stocksTotal) : '$0'}
      >
        {hasStocks ? (
          walletPositions.map((pos, i) => (
            <HoldingRow key={pos.token} pos={pos} isLast={i === walletPositions.length - 1} onPress={() => setSelectedAsset(pos)} />
          ))
        ) : (
          <View style={styles.emptyCta}>
            <Text style={styles.emptyCtaText}>
              Transfer stocks from your broker{'\n'}or deposit directly
            </Text>
            <TouchableOpacity style={styles.ctaButton} activeOpacity={0.7} onPress={() => setDepositVisible(true)}>
              <Text style={styles.ctaText}>Deposit Stocks</Text>
            </TouchableOpacity>
          </View>
        )}
      </SectionPanel>

    </ScrollView>

    <DepositDrawer
      visible={depositVisible}
      onClose={() => setDepositVisible(false)}
      onDeposit={handleDeposit}
    />
    <BuyDrawer
      visible={buyVisible}
      onClose={() => setBuyVisible(false)}
    />
    <AssetDetailDrawer
      visible={!!selectedAsset}
      onClose={() => setSelectedAsset(null)}
      asset={selectedAsset}
    />
    </>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 40 },

  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { fontSize: 13, fontFamily: 'Inter_500Medium', color: C.muted },

  // Header
  header: {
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

  // Action buttons
  actionRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 24,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: C.fg,
    height: 46,
    borderRadius: 14,
  },
  actionButtonText: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    color: '#ffffff',
    letterSpacing: -0.2,
  },
  actionButtonOutline: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'transparent',
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  actionButtonOutlineText: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    color: C.fg,
    letterSpacing: -0.2,
  },

  // Panels
  panel: {
    borderWidth: 0.5,
    borderColor: C.border,
    borderRadius: 16,
    backgroundColor: 'rgba(100, 116, 139, 0.04)',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 4,
    marginBottom: 16,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  panelTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  panelLabel: {
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
    letterSpacing: 0.5,
    color: C.accent,
  },
  panelAmount: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    color: C.fg,
    letterSpacing: -0.3,
  },

  // Empty vault
  emptyVault: {
    alignItems: 'center',
    paddingTop: 16,
    paddingBottom: 16,
  },
  illustrationWrap: {
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
    color: C.fg,
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
    textAlign: 'center',
    lineHeight: 18,
  },

  // Empty CTAs
  emptyCta: {
    alignItems: 'center',
    paddingTop: 16,
    paddingBottom: 12,
    gap: 12,
  },
  emptyCtaText: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
    textAlign: 'center',
    lineHeight: 18,
  },
  ctaButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: C.fg,
    paddingVertical: 11,
    paddingHorizontal: 32,
    borderRadius: 14,
  },
  ctaText: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    color: '#ffffff',
    letterSpacing: -0.2,
  },

  // Cash icon
  cashIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(226, 232, 240, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Shared rows
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 0.5,
    borderBottomColor: C.borderFaint,
    gap: 12,
  },
  rowLast: { borderBottomWidth: 0 },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    flexShrink: 0,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  info: { flex: 1, gap: 2 },
  ticker: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: C.fg },
  detail: { fontSize: 11, fontFamily: 'Inter_500Medium', color: C.muted },
  valueBlock: { alignItems: 'flex-end', gap: 2 },
  value: { fontSize: 14, fontFamily: 'Inter_500Medium', color: C.fg },
  gain: { fontSize: 11, fontFamily: 'Inter_500Medium' },

  // Loan panel
  loanPanel: {
    borderWidth: 0.5,
    borderColor: C.border,
    borderRadius: 16,
    backgroundColor: '#ffffff',
    padding: 20,
    marginBottom: 16,
  },
  loanTop: {
    marginBottom: 20,
  },
  loanLabel: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
  },
  loanAmount: {
    fontSize: 32,
    fontFamily: 'Inter_400Regular',
    color: C.fg,
    letterSpacing: -0.03 * 32,
    lineHeight: 38,
    marginTop: 2,
  },
  loanPill: {
    alignSelf: 'flex-start',
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
  },
  loanPillText: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
  },

  // LTV meter
  loanMeterWrap: {
    marginBottom: 20,
  },
  loanMeterTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(0,0,0,0.06)',
    overflow: 'visible',
    position: 'relative',
  },
  loanMarker: {
    position: 'absolute',
    top: -4,
    width: 3,
    height: 16,
    backgroundColor: C.fg,
    borderRadius: 1.5,
    zIndex: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.25,
    shadowRadius: 2,
  },
  loanMeterLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  loanMeterLabel: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
  },

  // Stats
  loanStats: {
    paddingTop: 16,
    borderTopWidth: 0.5,
    borderTopColor: C.borderFaint,
    gap: 14,
    marginBottom: 20,
  },
  loanStatRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  loanStatLabel: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
  },
  loanStatValue: {
    fontSize: 17,
    fontFamily: 'Inter_600SemiBold',
    color: C.fg,
  },
  loanStatUnit: {
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
    color: C.muted,
  },

  // Loan buttons
  loanButtons: {
    gap: 10,
  },
  loanBtnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: C.fg,
    height: 48,
    borderRadius: 12,
  },
  loanBtnPrimaryText: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    color: '#ffffff',
  },
});
