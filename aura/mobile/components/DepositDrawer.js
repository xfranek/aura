import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { ArrowRight, Building2, Wallet, RefreshCw } from 'lucide-react-native';
import { C } from '../theme';
import { api } from '../api';
import BottomDrawer from './BottomDrawer';

const METHODS = [
  { id: 'apple_pay', label: 'Apple Pay', subtitle: 'Instant deposit' },
  { id: 'robinhood', label: 'Robinhood', subtitle: 'Migrate your stocks' },
  { id: 'broker', label: 'Other broker', subtitle: 'Transfer stocks' },
  { id: 'crypto', label: 'Crypto transfer', subtitle: 'Send USDC or USDT' },
];

function AppleLogo({ size = 16, color = 'white' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Path d="M17.05 20.28c-.98.95-2.05-.2-3.08-.2-1.06 0-2.25 1.18-3.18.2C7.6 16.93 3.5 12.35 5.67 7.92c.9-1.83 2.7-2.96 4.58-2.96 1.2 0 2.38.62 3.08.62.67 0 2.04-.77 3.44-.65 1.86.08 3.18 1.02 3.97 2.55-3.6 2.1-2.7 6.73.62 8.03-.7 1.73-1.06 2.5-2.31 4.77zM15.1 2c.1 1.56-.47 3.1-1.3 4.2-.87 1.13-2.3 2-3.7 1.92-.15-1.5.5-3.07 1.36-4.12C12.36 2.87 13.87 2.1 15.1 2z" />
    </Svg>
  );
}

function MethodIcon({ id }) {
  if (id === 'apple_pay') return <AppleLogo size={20} color={C.fg} />;
  if (id === 'robinhood') return <RefreshCw size={20} color={C.fg} strokeWidth={1.5} />;
  if (id === 'broker') return <Building2 size={20} color={C.fg} strokeWidth={1.5} />;
  if (id === 'crypto') return <Wallet size={20} color={C.fg} strokeWidth={1.5} />;
  return null;
}

export default function DepositDrawer({ visible, onClose, onDeposit }) {
  const [step, setStep] = useState('methods'); // methods | apple_pay | broker | success
  const [amount, setAmount] = useState('');
  const [loading, setLoading] = useState(false);

  const handleClose = useCallback(() => {
    setStep('methods');
    setAmount('');
    setLoading(false);
    onClose();
  }, [onClose]);

  const selectMethod = (id) => {
    console.log('[DepositDrawer] selectMethod:', id);
    if (id === 'apple_pay') {
      setStep('apple_pay');
    } else {
      // For demo: robinhood, broker, crypto all show coming soon
      setStep('coming_soon');
    }
  };

  const handleApplePay = async () => {
    console.log('[DepositDrawer] handleApplePay called, amount:', amount);
    const num = parseFloat(amount);
    if (!num || num <= 0) {
      console.log('[DepositDrawer] invalid amount, skipping');
      return;
    }
    setLoading(true);
    try {
      console.log('[DepositDrawer] calling api.depositCash with', num);
      await api.depositCash(num);
      console.log('[DepositDrawer] deposit success, refreshing');
      if (onDeposit) await onDeposit(num);
      setStep('success');
    } catch (e) {
      console.error('[DepositDrawer] deposit failed:', e);
    } finally {
      setLoading(false);
    }
  };

  return (
    <BottomDrawer visible={visible} onClose={handleClose} height={0.55}>
      {step === 'methods' && (
        <View style={styles.content}>
          <Text style={styles.title}>Deposit</Text>
          <Text style={styles.subtitle}>Add cash or transfer stocks</Text>

          <View style={styles.methods}>
            {METHODS.map((m) => (
              <TouchableOpacity
                key={m.id}
                style={styles.methodRow}
                activeOpacity={0.6}
                onPress={() => selectMethod(m.id)}
              >
                <View style={styles.methodIconWrap}>
                  <MethodIcon id={m.id} />
                </View>
                <View style={styles.methodInfo}>
                  <Text style={styles.methodLabel}>{m.label}</Text>
                  <Text style={styles.methodSub}>{m.subtitle}</Text>
                </View>
                <ArrowRight size={16} color={C.muted} strokeWidth={1.5} />
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}

      {step === 'apple_pay' && (
        <View style={styles.content}>
          <Text style={styles.title}>Add Cash</Text>
          <Text style={styles.subtitle}>Enter amount to deposit</Text>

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

          <TouchableOpacity
            style={[styles.payButton, (!amount || parseFloat(amount) <= 0) && styles.payButtonDisabled]}
            activeOpacity={0.7}
            onPress={handleApplePay}
            disabled={loading || !amount || parseFloat(amount) <= 0}
          >
            {loading ? (
              <ActivityIndicator size="small" color="white" />
            ) : (
              <>
                <AppleLogo size={16} color="white" />
                <Text style={styles.payButtonText}>Pay {amount ? `$${parseFloat(amount).toLocaleString()}` : ''}</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity style={styles.backLink} activeOpacity={0.6} onPress={() => { setStep('methods'); setAmount(''); }}>
            <Text style={styles.backLinkText}>Back</Text>
          </TouchableOpacity>
        </View>
      )}

      {step === 'success' && (
        <View style={[styles.content, styles.successContent]}>
          <View style={styles.successCheck}>
            <Text style={styles.successCheckText}>✓</Text>
          </View>
          <Text style={styles.successTitle}>${parseFloat(amount).toLocaleString()} deposited</Text>
          <Text style={styles.successSub}>Cash is ready to invest</Text>

          <TouchableOpacity style={styles.doneButton} activeOpacity={0.7} onPress={handleClose}>
            <Text style={styles.doneButtonText}>Done</Text>
          </TouchableOpacity>
        </View>
      )}

      {step === 'coming_soon' && (
        <View style={[styles.content, styles.successContent]}>
          <Text style={styles.title}>Coming Soon</Text>
          <Text style={styles.subtitle}>Stock transfers will be available shortly</Text>

          <TouchableOpacity style={styles.backLink} activeOpacity={0.6} onPress={() => setStep('methods')}>
            <Text style={styles.backLinkText}>Back</Text>
          </TouchableOpacity>
        </View>
      )}
    </BottomDrawer>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingHorizontal: 24 },

  title: {
    fontSize: 20,
    fontFamily: 'Inter_700Bold',
    color: C.fg,
    letterSpacing: -0.5,
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    color: C.muted,
    marginBottom: 24,
  },

  // Method list
  methods: { gap: 4 },
  methodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 0.5,
    borderBottomColor: C.borderFaint,
    gap: 12,
  },
  methodIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(241, 245, 249, 0.8)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  methodImg: {
    width: 24,
    height: 24,
    borderRadius: 6,
  },
  methodInfo: { flex: 1, gap: 2 },
  methodLabel: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: C.fg },
  methodSub: { fontSize: 11, fontFamily: 'Inter_500Medium', color: C.muted },

  // Amount input
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 32,
  },
  amountPrefix: {
    fontSize: 40,
    fontFamily: 'Inter_700Bold',
    color: C.fg,
    letterSpacing: -1,
  },
  amountInput: {
    fontSize: 40,
    fontFamily: 'Inter_700Bold',
    color: C.fg,
    textAlign: 'center',
    minWidth: 60,
    paddingVertical: 8,
    letterSpacing: -1,
  },

  // Apple Pay button
  payButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#000000',
    height: 50,
    borderRadius: 14,
  },
  payButtonDisabled: {
    opacity: 0.4,
  },
  payButtonText: {
    fontSize: 16,
    fontFamily: 'Inter_600SemiBold',
    color: '#ffffff',
  },

  // Back
  backLink: { alignItems: 'center', paddingTop: 16 },
  backLinkText: { fontSize: 14, fontFamily: 'Inter_500Medium', color: C.muted },

  // Success
  successContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  successCheck: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: C.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  successCheckText: {
    fontSize: 28,
    color: '#ffffff',
    fontWeight: '700',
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
  doneButton: {
    backgroundColor: C.fg,
    paddingVertical: 13,
    paddingHorizontal: 48,
    borderRadius: 14,
  },
  doneButtonText: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
    color: '#ffffff',
  },
});
