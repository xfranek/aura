import { useState } from 'react';
import { StyleSheet, Text, View, TextInput, TouchableOpacity, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { useApp } from '../store';

export default function LoginScreen() {
  const { login, useDemo, loggingIn, error } = useApp();
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');

  const canSubmit = email.trim().length > 0 && password.length > 0 && !loggingIn;

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.inner}>

        <Text style={styles.brand}>AURA</Text>
        <Text style={styles.sub}>Sign in or create account</Text>

        <View style={styles.form}>
          <TextInput
            style={styles.input}
            placeholder="Email"
            placeholderTextColor="#94a3b8"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoCorrect={false}
          />
          <TextInput
            style={styles.input}
            placeholder="Password"
            placeholderTextColor="#94a3b8"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />

          {error && <Text style={styles.error}>{error}</Text>}

          <TouchableOpacity
            style={[styles.btn, !canSubmit && styles.btnDisabled]}
            activeOpacity={0.7}
            onPress={() => login(email.trim(), password)}
            disabled={!canSubmit}
          >
            {loggingIn
              ? <ActivityIndicator size="small" color="#ffffff" />
              : <Text style={styles.btnText}>Continue</Text>
            }
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.demoBtn, loggingIn && styles.btnDisabled]}
            activeOpacity={0.7}
            onPress={() => useDemo()}
            disabled={loggingIn}
          >
            <Text style={styles.demoBtnText}>Use demo portfolio</Text>
          </TouchableOpacity>
        </View>

      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#f8fafc' },
  inner: { flex: 1, justifyContent: 'center', paddingHorizontal: 32 },

  brand: { fontSize: 28, fontFamily: 'Inter_700Bold', letterSpacing: 6, color: '#1e293b', textAlign: 'center' },
  sub: { fontSize: 14, fontFamily: 'Inter_500Medium', color: '#94a3b8', textAlign: 'center', marginTop: 8, marginBottom: 40 },

  form: { gap: 12 },
  input: {
    height: 52,
    borderRadius: 12,
    borderWidth: 0.5,
    borderColor: 'rgba(226,232,240,0.8)',
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    fontSize: 15,
    fontFamily: 'Inter_500Medium',
    color: '#1e293b',
  },
  error: { fontSize: 13, fontFamily: 'Inter_500Medium', color: '#ef4444', textAlign: 'center' },
  btn: {
    height: 52,
    borderRadius: 12,
    backgroundColor: '#1e293b',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  btnDisabled: { opacity: 0.4 },
  btnText: { fontSize: 15, fontFamily: 'Inter_600SemiBold', color: '#ffffff' },
  demoBtn: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(30,41,59,0.12)',
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  demoBtnText: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: '#1e293b' },
});
