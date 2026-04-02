import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  FlatList,
  Image,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { ArrowLeft, Check } from 'lucide-react-native';
import { C } from '../theme';
import { stock } from '../stocks';
import { fmtUsd } from '../data';
import { getMidPrice } from '../prices';

// Only stocks deployed on-chain (from deployments.json)
const DEPLOYED_STOCKS = ['AAPLx', 'AMZNx', 'TSLAx', 'NVDAx', 'NFLXx', 'KOx', 'BRK.Bx'];
import { api } from '../api';
import { useApp } from '../store';
import BottomDrawer from './BottomDrawer';

export default function BuyDrawer({ visible, onClose }) {
  const { portfolio, refreshAll } = useApp();
  const [step, setStep] = useState('select'); // select | amount | loading | success
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [amount, setAmount] = useState('');
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);

  const cashBalance = Number(portfolio?.cashBalance) || 0;

  const handleClose = useCallback(() => {
    setStep('select');
    setSearch('');
    setSelected(null);
    setAmount('');
    setError(null);
    setResult(null);
    onClose();
  }, [onClose]);

  const filtered = DEPLOYED_STOCKS.filter((sym) => {
    if (!search) return true;
    const s = stock(sym);
    const q = search.toLowerCase();
    return sym.toLowerCase().includes(q) || s.name.toLowerCase().includes(q);
  });

  const selectStock = (sym) => {
    setSelected(sym);
    setAmount('');
    setError(null);
    setStep('amount');
  };

  const goBack = () => {
    setStep('select');
    setSelected(null);
    setAmount('');
    setError(null);
  };

  const selectedStock = selected ? stock(selected) : null;
  const selectedPrice = selected ? (getMidPrice(selected) || 0) : 0;
  const numAmount = parseFloat(amount) || 0;
  const shares = selectedPrice > 0 ? numAmount / selectedPrice : 0;
  const canBuy = numAmount > 0 && numAmount <= cashBalance;

  const handleBuy = async () => {
    if (!canBuy) return;
    setStep('loading');
    setError(null);
    try {
      // Strip the 'x' suffix for the backend (AAPLx -> AAPL)
      const token = selected.replace(/x$/i, '');
      console.log('[BuyDrawer] buying', token, 'for $', numAmount);
      const res = await api.buyStock(token, numAmount);
      console.log('[BuyDrawer] buy result:', res);
      setResult(res);
      await refreshAll();
      setStep('success');
    } catch (e) {
      console.error('[BuyDrawer] buy failed:', e);
      setError(e.message || 'Purchase failed');
      setStep('amount');
    }
  };

  const renderStockRow = ({ item: sym }) => {
    const s = stock(sym);
    const price = getMidPrice(sym) || 0;
    return (
      <TouchableOpacity
        style={styles.stockRow}
        activeOpacity={0.6}
        onPress={() => selectStock(sym)}
      >
        <View style={styles.stockRowLeft}>
          {s.icon && <Image source={s.icon} style={styles.stockIcon} />}
          <View style={styles.stockInfo}>
            <Text style={styles.stockSymbol}>{sym}</Text>
            <Text style={styles.stockName} numberOfLines={1}>{s.name}</Text>
          </View>
        </View>
        <Text style={styles.stockPrice}>{fmtUsd(price)}</Text>
      </TouchableOpacity>
    );
  };

  return (
    <BottomDrawer visible={visible} onClose={handleClose}>
      {step === 'select' && (
        <View style={styles.content}>
          <Text style={styles.title}>Buy Stock</Text>
          <Text style={styles.cashLabel}>
            Available cash: <Text style={styles.cashAmount}>{fmtUsd(cashBalance)}</Text>
          </Text>

          <TextInput
            style={styles.searchInput}
            placeholder="Search stocks..."
            placeholderTextColor={C.muted}
            value={search}
            onChangeText={setSearch}
            autoCorrect={false}
            autoCapitalize="none"
          />
          <FlatList
            data={filtered}
            keyExtractor={(item) => item}
            renderItem={renderStockRow}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            style={styles.list}
            ListEmptyComponent={
              <Text style={styles.emptyText}>No stocks with available prices</Text>
            }
          />
        </View>
      )}

      {step === 'amount' && (
        <View style={styles.content}>
          <TouchableOpacity style={styles.backBtn} onPress={goBack} activeOpacity={0.6}>
            <ArrowLeft size={20} color={C.fg} strokeWidth={1.5} />
          </TouchableOpacity>

          <View style={styles.selectedHeader}>
            {selectedStock?.icon && (
              <Image source={selectedStock.icon} style={styles.selectedIcon} />
            )}
            <Text style={styles.selectedSymbol}>{selected}</Text>
            <Text style={styles.selectedName}>{selectedStock?.name}</Text>
            <Text style={styles.selectedPrice}>{fmtUsd(selectedPrice)}</Text>
          </View>

          <Text style={styles.helperText}>
            Enter how many USD you want to invest. This screen buys by dollar amount, not by share count.
          </Text>

          <View style={styles.amountRow}>
            <Text style={styles.amountPrefix}>$</Text>
            <TextInput
              style={styles.amountInput}
              value={amount}
              onChangeText={setAmount}
              keyboardType="numeric"
              placeholder="0"
              placeholderTextColor={C.muted}
              autoFocus
            />
          </View>

          <Text style={styles.sharesEstimate}>
            ≈ {shares.toFixed(4)} shares
          </Text>

          {numAmount > cashBalance && (
            <Text style={styles.errorText}>Insufficient cash balance</Text>
          )}
          {error && <Text style={styles.errorText}>{error}</Text>}

          <TouchableOpacity
            style={[styles.buyBtn, !canBuy && styles.buyBtnDisabled]}
            activeOpacity={0.7}
            onPress={handleBuy}
            disabled={!canBuy}
          >
            <Text style={styles.buyBtnText}>
              Buy {selected}{numAmount > 0 ? ` for ${fmtUsd(numAmount)}` : ''}
            </Text>
          </TouchableOpacity>

          <Text style={styles.cashHint}>
            Cash available: {fmtUsd(cashBalance)}
          </Text>
        </View>
      )}

      {step === 'loading' && (
        <View style={[styles.content, styles.centerContent]}>
          <ActivityIndicator size="large" color={C.fg} />
          <Text style={styles.loadingText}>Purchasing {selected}...</Text>
        </View>
      )}

      {step === 'success' && (
        <View style={[styles.content, styles.centerContent]}>
          <View style={styles.successCheck}>
            <Check size={28} color="#ffffff" strokeWidth={2.5} />
          </View>
          <Text style={styles.successTitle}>
            {result?.shares?.toFixed(4)} {selected}
          </Text>
          <Text style={styles.successSub}>
            Purchased for {fmtUsd(result?.amountUsd || numAmount)}
          </Text>
          <TouchableOpacity style={styles.doneBtn} activeOpacity={0.7} onPress={handleClose}>
            <Text style={styles.doneBtnText}>Done</Text>
          </TouchableOpacity>
        </View>
      )}
    </BottomDrawer>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingHorizontal: 20 },
  centerContent: { alignItems: 'center', justifyContent: 'center' },

  title: {
    fontSize: 20,
    fontFamily: 'Inter_700Bold',
    color: C.fg,
    letterSpacing: -0.5,
    marginBottom: 4,
  },
  cashLabel: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
    marginBottom: 16,
  },
  cashAmount: {
    color: C.fg,
    fontFamily: 'Inter_600SemiBold',
  },

  searchInput: {
    height: 44,
    backgroundColor: 'rgba(241, 245, 249, 0.8)',
    borderRadius: 10,
    paddingHorizontal: 16,
    color: C.fg,
    fontFamily: 'Inter_500Medium',
    fontSize: 14,
    marginBottom: 8,
  },
  list: { flex: 1 },
  stockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 0.5,
    borderBottomColor: C.borderFaint,
  },
  stockRowLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 12 },
  stockIcon: { width: 32, height: 32, borderRadius: 8, marginRight: 12 },
  stockInfo: { flex: 1 },
  stockSymbol: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: C.fg },
  stockName: { fontSize: 12, fontFamily: 'Inter_400Regular', color: C.muted, marginTop: 1 },
  stockPrice: { fontSize: 14, fontFamily: 'Inter_500Medium', color: C.fg },
  emptyText: { fontSize: 13, fontFamily: 'Inter_500Medium', color: C.muted, textAlign: 'center', paddingTop: 32 },

  // Amount step
  backBtn: { paddingVertical: 8, marginBottom: 8, alignSelf: 'flex-start' },
  selectedHeader: { alignItems: 'center', paddingTop: 4, paddingBottom: 24 },
  selectedIcon: { width: 48, height: 48, borderRadius: 12, marginBottom: 10 },
  selectedSymbol: { fontSize: 16, fontFamily: 'Inter_700Bold', color: C.fg },
  selectedName: { fontSize: 13, fontFamily: 'Inter_400Regular', color: C.muted, marginTop: 2 },
  selectedPrice: { fontSize: 14, fontFamily: 'Inter_500Medium', color: C.accent, marginTop: 6 },
  helperText: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 16,
    paddingHorizontal: 8,
  },

  amountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  amountPrefix: { fontSize: 40, fontFamily: 'Inter_700Bold', color: C.fg, letterSpacing: -1 },
  amountInput: { fontSize: 40, fontFamily: 'Inter_700Bold', color: C.fg, textAlign: 'center', minWidth: 60, paddingVertical: 8, letterSpacing: -1 },
  sharesEstimate: { fontSize: 14, fontFamily: 'Inter_500Medium', color: C.muted, textAlign: 'center', marginBottom: 24 },

  errorText: { fontSize: 13, fontFamily: 'Inter_500Medium', color: C.red, textAlign: 'center', marginBottom: 12 },

  buyBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 50,
    borderRadius: 14,
    backgroundColor: C.fg,
  },
  buyBtnDisabled: { opacity: 0.35 },
  buyBtnText: { fontSize: 15, fontFamily: 'Inter_600SemiBold', color: '#ffffff' },

  cashHint: { fontSize: 12, fontFamily: 'Inter_500Medium', color: C.muted, textAlign: 'center', marginTop: 12 },

  // Loading
  loadingText: { fontSize: 15, fontFamily: 'Inter_500Medium', color: C.muted, marginTop: 16 },

  // Success
  successCheck: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: C.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  successTitle: {
    fontSize: 20,
    fontFamily: 'Inter_700Bold',
    color: C.fg,
    letterSpacing: -0.5,
    marginBottom: 4,
  },
  successSub: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
    marginBottom: 32,
  },
  doneBtn: {
    backgroundColor: C.fg,
    paddingVertical: 13,
    paddingHorizontal: 48,
    borderRadius: 14,
  },
  doneBtnText: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
    color: '#ffffff',
  },
});
