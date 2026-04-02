import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { X } from 'lucide-react-native';
import { C } from '../theme';
import { api } from '../api';

function parseXperxQrContent(value) {
  try {
    const parsed = new URL(String(value || ''));
    const segments = parsed.pathname.split('/').filter(Boolean);
    const verifyIndex = segments.indexOf('verify');
    const sessionId = verifyIndex >= 0 ? segments[verifyIndex + 1] : null;
    const nonce = parsed.searchParams.get('t');
    if (!sessionId || !nonce) return null;
    return { sessionId, nonce };
  } catch {
    return null;
  }
}

export default function PerksScannerModal({ visible, onClose, onVerified }) {
  const scrollRef = useRef(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  const [scanLocked, setScanLocked] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');

  useEffect(() => {
    if (!visible) {
      setIsSubmitting(false);
      setMessage(null);
      setError(null);
      setScanLocked(false);
      setManualOpen(false);
      setManualCode('');
      return;
    }

    if (!permission) return;
    if (!permission.granted && permission.canAskAgain) {
      void requestPermission();
    }
  }, [permission, requestPermission, visible]);

  const scannerEnabled = useMemo(
    () => visible && permission?.granted && !isSubmitting && !scanLocked && !manualOpen,
    [isSubmitting, manualOpen, permission?.granted, scanLocked, visible],
  );

  useEffect(() => {
    if (!manualOpen) return;

    const timer = setTimeout(() => {
      scrollRef.current?.scrollToEnd?.({ animated: true });
    }, 180);

    return () => clearTimeout(timer);
  }, [manualOpen]);

  async function handleVerificationSuccess(result, successMessage) {
    setMessage(successMessage);
    await onVerified?.(result);
    setTimeout(() => {
      onClose?.();
    }, 900);
  }

  async function handleBarcodeScanned(event) {
    if (!scannerEnabled) return;

    const qrContent = event?.data?.trim();
    const parsed = parseXperxQrContent(qrContent);
    if (!parsed) {
      setScanLocked(true);
      setError('This QR code is not an xPerx verification session.');
      return;
    }

    setScanLocked(true);
    setIsSubmitting(true);
    setError(null);
    setMessage('Verifying Berkshire access...');

    try {
      const result = await api.scanPerksQr(qrContent);

      if (result.status !== 'verified' || !result.accepted) {
        throw new Error(result.message || 'xPerx could not verify this wallet for Berkshire access.');
      }

      await handleVerificationSuccess(result, 'Berkshire status is now active.');
    } catch (err) {
      setError(err.message || 'QR verification failed');
      setMessage(null);
      setScanLocked(false);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleManualSubmit() {
    const code = manualCode.replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      setError('Enter the 6-digit code shown below the Berkshire QR.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setMessage('Verifying Berkshire access...');

    try {
      const result = await api.scanPerksCode(code);
      if (result.status !== 'verified' || !result.accepted) {
        throw new Error(result.message || 'xPerx could not verify this 6-digit code.');
      }

      await handleVerificationSuccess(result, 'Berkshire status is now active.');
    } catch (err) {
      setError(err.message || '6-digit code verification failed');
      setMessage(null);
    } finally {
      setIsSubmitting(false);
    }
  }

  const permissionDenied = visible && permission && !permission.granted && !permission.canAskAgain;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.root}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <Text style={styles.eyebrow}>SCAN BERKSHIRE QR</Text>
            <Text style={styles.title}>Unlock shareholder pricing with xPerx</Text>
          </View>
          <Pressable onPress={onClose} style={styles.closeButton}>
            <X size={20} color={C.fg} strokeWidth={2.2} />
          </Pressable>
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.body}
          contentContainerStyle={styles.bodyContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {permission?.granted ? (
            <View style={[styles.cameraWrap, manualOpen && styles.cameraWrapCompact]}>
              <CameraView
                style={[styles.camera, manualOpen && styles.cameraCompact]}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={scannerEnabled ? handleBarcodeScanned : undefined}
              />
              <View pointerEvents="none" style={styles.overlay}>
                <View style={[styles.frame, manualOpen && styles.frameCompact]} />
              </View>
            </View>
          ) : (
            <View style={styles.permissionCard}>
              <Text style={styles.permissionTitle}>Camera access is needed to scan Berkshire QR codes.</Text>
              <Text style={styles.permissionCopy}>
                Open camera permission for this app, then come back here and scan the QR shown on the Berkshire page.
              </Text>
              {!permissionDenied && (
                <Pressable style={styles.primaryButton} onPress={() => requestPermission()}>
                  <Text style={styles.primaryButtonText}>Allow camera</Text>
                </Pressable>
              )}
            </View>
          )}

          <View style={styles.altSection}>
            <Pressable
              style={[styles.altButton, manualOpen && styles.altButtonOpen]}
              onPress={() => {
                setManualOpen((value) => !value);
                setError(null);
              }}
            >
              <Text style={styles.altButtonText}>
                {manualOpen ? 'Hide 6-digit code entry' : 'Alternative: enter 6-digit code'}
              </Text>
            </Pressable>

            {manualOpen && (
              <View style={styles.manualCard}>
                <Text style={styles.manualTitle}>Enter 6-digit code</Text>
                <Text style={styles.manualCopy}>
                  Use the number shown below the Berkshire QR if scanning is inconvenient.
                </Text>
                <TextInput
                  value={manualCode}
                  onChangeText={(value) => setManualCode(value.replace(/\D/g, '').slice(0, 6))}
                  keyboardType="number-pad"
                  placeholder="123456"
                  placeholderTextColor="#94a3b8"
                  maxLength={6}
                  style={styles.manualInput}
                />
                <Pressable
                  style={[styles.primaryAction, isSubmitting && styles.primaryActionDisabled]}
                  disabled={isSubmitting}
                  onPress={() => void handleManualSubmit()}
                >
                  <Text style={styles.primaryActionText}>
                    {isSubmitting ? 'Submitting...' : 'Submit code'}
                  </Text>
                </Pressable>
              </View>
            )}
          </View>

          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>How this works</Text>
            <Text style={styles.infoCopy}>
              Scan the QR generated on the Berkshire page. Castar sends the session to xPerx, xPerx verifies your holdings, and Berkshire updates status from signed webhooks.
            </Text>

            {isSubmitting && (
              <View style={styles.statusRow}>
                <ActivityIndicator size="small" color={C.fg} />
                <Text style={styles.statusText}>{message || 'Submitting scan...'}</Text>
              </View>
            )}

            {!isSubmitting && message && <Text style={styles.successText}>{message}</Text>}
            {error && <Text style={styles.errorText}>{error}</Text>}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#020617',
  },
  header: {
    paddingTop: 64,
    paddingHorizontal: 24,
    paddingBottom: 18,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  headerCopy: {
    flex: 1,
    paddingRight: 16,
  },
  eyebrow: {
    fontSize: 11,
    letterSpacing: 2.4,
    fontFamily: 'Inter_600SemiBold',
    color: 'rgba(226,232,240,0.7)',
    marginBottom: 10,
  },
  title: {
    maxWidth: 260,
    fontSize: 26,
    lineHeight: 30,
    fontFamily: 'Inter_700Bold',
    color: '#f8fafc',
  },
  closeButton: {
    width: 42,
    height: 42,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
  },
  body: {
    flex: 1,
  },
  bodyContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingBottom: 28,
    gap: 18,
  },
  cameraWrap: {
    overflow: 'hidden',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    backgroundColor: '#0f172a',
    minHeight: 420,
  },
  cameraWrapCompact: {
    minHeight: 260,
  },
  camera: {
    flex: 1,
    minHeight: 420,
  },
  cameraCompact: {
    minHeight: 260,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(2,6,23,0.22)',
  },
  frame: {
    width: 250,
    height: 250,
    borderRadius: 28,
    borderWidth: 2,
    borderColor: '#ffffff',
    backgroundColor: 'transparent',
  },
  frameCompact: {
    width: 180,
    height: 180,
    borderRadius: 22,
  },
  permissionCard: {
    borderRadius: 28,
    padding: 24,
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  permissionTitle: {
    fontSize: 19,
    lineHeight: 26,
    fontFamily: 'Inter_600SemiBold',
    color: '#f8fafc',
    marginBottom: 10,
  },
  permissionCopy: {
    fontSize: 14,
    lineHeight: 22,
    fontFamily: 'Inter_400Regular',
    color: 'rgba(226,232,240,0.76)',
    marginBottom: 18,
  },
  primaryButton: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
  },
  primaryButtonText: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    color: '#0f172a',
  },
  infoCard: {
    borderRadius: 24,
    padding: 20,
    backgroundColor: '#ffffff',
  },
  altSection: {
    gap: 12,
  },
  altButton: {
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  altButtonOpen: {
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  altButtonText: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    color: '#f8fafc',
    textAlign: 'center',
  },
  infoTitle: {
    fontSize: 16,
    fontFamily: 'Inter_600SemiBold',
    color: C.fg,
    marginBottom: 8,
  },
  infoCopy: {
    fontSize: 13,
    lineHeight: 20,
    fontFamily: 'Inter_400Regular',
    color: C.fgLight,
  },
  manualCard: {
    marginTop: 10,
    borderRadius: 18,
    padding: 16,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: 'rgba(226,232,240,0.9)',
  },
  manualTitle: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    color: C.fg,
    marginBottom: 6,
  },
  manualCopy: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: 'Inter_400Regular',
    color: C.fgLight,
    marginBottom: 12,
  },
  manualInput: {
    borderWidth: 1,
    borderColor: 'rgba(203,213,225,1)',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#ffffff',
    fontSize: 24,
    letterSpacing: 8,
    fontFamily: 'Inter_700Bold',
    color: C.fg,
    textAlign: 'center',
  },
  primaryAction: {
    marginTop: 12,
    alignSelf: 'flex-start',
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 12,
    backgroundColor: '#0f172a',
  },
  primaryActionDisabled: {
    opacity: 0.6,
  },
  primaryActionText: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    color: '#ffffff',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 16,
  },
  statusText: {
    fontSize: 14,
    fontFamily: 'Inter_500Medium',
    color: C.fg,
  },
  successText: {
    marginTop: 16,
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    color: C.green,
  },
  errorText: {
    marginTop: 16,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Inter_500Medium',
    color: '#f87171',
  },
});
