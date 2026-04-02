import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Image,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { ArrowDownToLine, ArrowUpFromLine, DollarSign, TrendingDown } from 'lucide-react-native';
import { C } from '../theme';
import { fmtUsd } from '../data';
import { stock } from '../stocks';
import { api } from '../api';
import { useApp } from '../store';
import BottomDrawer from './BottomDrawer';

export default function AssetDetailDrawer({ visible, onClose, asset }) {
  const { refreshAll } = useApp();
  const [loading, setLoading] = useState(null); // 'deposit' | 'withdraw' | 'sell' | null
  const [done, setDone] = useState(null); // 'deposit' | 'withdraw' | 'sell' | null

  const handleClose = useCallback(() => {
    setLoading(null);
    setDone(null);
    onClose();
  }, [onClose]);

  if (!asset) return <BottomDrawer visible={false} onClose={onClose} height={0.45}><View /></BottomDrawer>;

  const isCash = asset.type === 'cash';
  const s = isCash ? null : stock(asset.token + 'x');
  const vault = Number(asset.balance) || 0;
  const wallet = Number(asset.walletBalance) || 0;
  const total = vault + wallet;
  const price = Number(asset.priceUSD) || 0;
  const totalValue = Number(asset.valueUSD) || 0;

  const canDeposit = wallet > 0;
  const canWithdraw = vault > 0;
  const canSell = wallet > 0;

  const handleDeposit = async () => {
    if (isCash || !canDeposit) return;
    setLoading('deposit');
    try {
      console.log(`[AssetDetail] depositing ${asset.token} to vault`);
      await api.deposit(asset.token);
      await refreshAll();
      setDone('deposit');
    } catch (e) {
      console.error('[AssetDetail] deposit failed:', e);
    } finally {
      setLoading(null);
    }
  };

  const handleWithdraw = async () => {
    // TODO: wire to withdraw endpoint when available
    console.log('[AssetDetail] withdraw not yet implemented');
  };

  const handleSell = async () => {
    if (isCash || !canSell) return;
    setLoading('sell');
    try {
      console.log(`[AssetDetail] selling ${asset.token} (${wallet} shares)`);
      await api.sellStock(asset.token);
      await refreshAll();
      setDone('sell');
    } catch (e) {
      console.error('[AssetDetail] sell failed:', e);
    } finally {
      setLoading(null);
    }
  };

  return (
    <BottomDrawer visible={visible} onClose={handleClose} height={0.45}>
      <View style={styles.content}>
        {/* Asset header */}
        <View style={styles.header}>
          {isCash ? (
            <View style={styles.cashIconLarge}>
              <DollarSign size={28} color={C.accent} strokeWidth={1.5} />
            </View>
          ) : (
            <Image source={s?.icon} style={styles.assetIcon} />
          )}
          <View style={styles.headerInfo}>
            <Text style={styles.assetName}>{isCash ? 'US Dollar' : s?.name}</Text>
            <Text style={styles.assetSymbol}>{isCash ? 'USD' : `${asset.token}x`}</Text>
          </View>
          <View style={styles.headerValue}>
            <Text style={styles.valueText}>{fmtUsd(isCash ? asset.cashBalance : totalValue)}</Text>
            {!isCash && <Text style={styles.priceText}>${price.toFixed(2)}</Text>}
          </View>
        </View>

        {/* Breakdown */}
        {!isCash && (
          <View style={styles.breakdown}>
            <View style={styles.breakdownRow}>
              <Text style={styles.breakdownLabel}>Vault (collateral)</Text>
              <Text style={styles.breakdownValue}>{vault.toFixed(4)} shares</Text>
            </View>
            <View style={styles.breakdownRow}>
              <Text style={styles.breakdownLabel}>Wallet (available)</Text>
              <Text style={styles.breakdownValue}>{wallet.toFixed(4)} shares</Text>
            </View>
            <View style={[styles.breakdownRow, styles.breakdownRowLast]}>
              <Text style={styles.breakdownLabel}>Total</Text>
              <Text style={[styles.breakdownValue, styles.breakdownTotal]}>{total.toFixed(4)} shares</Text>
            </View>
          </View>
        )}

        {/* Done message */}
        {done && (
          <View style={styles.doneMsg}>
            <Text style={styles.doneMsgText}>
              {done === 'deposit' ? 'Deposited to vault as collateral' : done === 'sell' ? 'Stock sold successfully' : 'Withdrawn from vault'}
            </Text>
          </View>
        )}

        {/* Actions */}
        {!isCash && !done && (
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.actionBtn, !canDeposit && styles.actionBtnDisabled]}
              activeOpacity={0.7}
              onPress={handleDeposit}
              disabled={!canDeposit || loading !== null}
            >
              {loading === 'deposit' ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <>
                  <ArrowDownToLine size={18} color="#ffffff" strokeWidth={1.5} />
                  <Text style={styles.actionBtnText}>Deposit to Vault</Text>
                </>
              )}
            </TouchableOpacity>

            {canSell && (
              <TouchableOpacity
                style={[styles.actionBtnOutline]}
                activeOpacity={0.7}
                onPress={handleSell}
                disabled={loading !== null}
              >
                {loading === 'sell' ? (
                  <ActivityIndicator size="small" color={C.fg} />
                ) : (
                  <>
                    <TrendingDown size={18} color={C.red} strokeWidth={1.5} />
                    <Text style={styles.actionBtnOutlineText}>Sell</Text>
                  </>
                )}
              </TouchableOpacity>
            )}

            {canWithdraw && (
              <TouchableOpacity
                style={[styles.actionBtnOutline]}
                activeOpacity={0.7}
                onPress={handleWithdraw}
                disabled={loading !== null}
              >
                <ArrowUpFromLine size={18} color={C.fg} strokeWidth={1.5} />
                <Text style={styles.actionBtnOutlineText}>Withdraw</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>
    </BottomDrawer>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingHorizontal: 24 },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 24,
  },
  assetIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
  },
  cashIconLarge: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(226, 232, 240, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerInfo: { flex: 1, gap: 2 },
  assetName: {
    fontSize: 17,
    fontFamily: 'Inter_600SemiBold',
    color: C.fg,
  },
  assetSymbol: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
  },
  headerValue: { alignItems: 'flex-end', gap: 2 },
  valueText: {
    fontSize: 17,
    fontFamily: 'Inter_600SemiBold',
    color: C.fg,
  },
  priceText: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
  },

  // Breakdown
  breakdown: {
    borderWidth: 0.5,
    borderColor: C.border,
    borderRadius: 12,
    paddingHorizontal: 16,
    marginBottom: 24,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 0.5,
    borderBottomColor: C.borderFaint,
  },
  breakdownRowLast: { borderBottomWidth: 0 },
  breakdownLabel: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
  },
  breakdownValue: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    color: C.fg,
  },
  breakdownTotal: {
    fontFamily: 'Inter_600SemiBold',
  },

  // Done
  doneMsg: {
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
    marginBottom: 24,
  },
  doneMsgText: {
    fontSize: 14,
    fontFamily: 'Inter_500Medium',
    color: C.green,
  },

  // Actions
  actions: {
    gap: 10,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: C.fg,
    height: 50,
    borderRadius: 14,
  },
  actionBtnText: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
    color: '#ffffff',
  },
  actionBtnOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'transparent',
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  actionBtnOutlineText: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
    color: C.fg,
  },
  actionBtnDisabled: {
    opacity: 0.35,
  },
});
