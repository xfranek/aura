import { useState, useRef, useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View, TouchableOpacity, Animated } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Home, PieChart, Star } from 'lucide-react-native';
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';

import HomeScreen from './screens/HomeScreen';
import WealthScreen from './screens/WealthScreen';
import PerksScreen from './screens/PerksScreen';
import LoginScreen from './screens/LoginScreen';
import { AppProvider, useApp } from './store';
import { fetchAllPrices } from './prices';

const COLORS = {
  fg: '#1e293b',
  muted: '#94a3b8',
};

const TABS = [
  { key: 'home',      label: 'Home',      Icon: Home },
  { key: 'wealth',    label: 'Wealth',     Icon: PieChart },
  { key: 'perks',     label: 'Perks',      Icon: Star },
];

const TAB_INDEX = Object.fromEntries(TABS.map((t, i) => [t.key, i]));

function Main() {
  const insets = useSafeAreaInsets();
  const { ready } = useApp();

  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  const [activeTab, setActiveTab] = useState('home');
  const [pricesReady, setPricesReady] = useState(false);
  const prevTabRef = useRef('home');

  useEffect(() => {
    fetchAllPrices().then(() => setPricesReady(true));
  }, []);
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const slideAnim = useRef(new Animated.Value(0)).current;

  function switchTab(key) {
    if (key === activeTab) return;
    const direction = TAB_INDEX[key] > TAB_INDEX[activeTab] ? 1 : -1;
    prevTabRef.current = activeTab;

    fadeAnim.setValue(1);
    slideAnim.setValue(0);
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 0, duration: 80, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: -direction * 20, duration: 80, useNativeDriver: true }),
    ]).start(() => {
      setActiveTab(key);
      slideAnim.setValue(direction * 30);
      Animated.parallel([
        Animated.timing(fadeAnim, { toValue: 1, duration: 180, useNativeDriver: true }),
        Animated.spring(slideAnim, { toValue: 0, tension: 120, friction: 12, useNativeDriver: true }),
      ]).start();
    });
  }

  if (!fontsLoaded) return null;
  if (!ready) return <LoginScreen />;

  function renderScreen(tab) {
    switch (tab) {
      case 'home':      return <HomeScreen />;
      case 'wealth':    return <WealthScreen />;
      case 'perks':     return <PerksScreen />;
      default:       return (
        <View style={styles.placeholder}>
          <Text style={styles.placeholderText}>{tab}</Text>
        </View>
      );
    }
  }

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />

      {/* Screen content — padded for status bar */}
      <View style={[styles.screenArea, { marginTop: insets.top }]}>
        <Animated.View style={[styles.screenContent, { opacity: fadeAnim, transform: [{ translateX: slideAnim }] }]}>
          {renderScreen(activeTab)}
        </Animated.View>
      </View>

      {/* Bottom nav — extends fully to screen edge */}
      <View style={styles.navWrapper}>
        <View style={styles.navBar}>
          {TABS.map(({ key, label, Icon }) => {
            const active = activeTab === key;
            return (
              <TouchableOpacity
                key={key}
                style={[styles.navItem, active && styles.navItemActive]}
                activeOpacity={0.7}
                onPress={() => switchTab(key)}
              >
                <Icon size={24} color={active ? COLORS.fg : COLORS.muted} strokeWidth={1.5} />
                <Text style={[styles.navLabel, active && styles.navLabelActive]}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {/* Spacer that fills home indicator area with nav background */}
        <View style={{ height: insets.bottom }} />
      </View>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <Main />
      </AppProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#f8fafc' },
  screenArea: { flex: 1, backgroundColor: '#f8fafc' },
  screenContent: { flex: 1 },

  placeholder: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  placeholderText: { color: '#94a3b8', fontSize: 16, textTransform: 'capitalize' },

  navWrapper: {
    backgroundColor: '#ffffff',
    borderTopWidth: 0.5,
    borderTopColor: 'rgba(226,232,240,0.6)',
  },
  navBar: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 8,
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    opacity: 0.4,
    paddingVertical: 6,
  },
  navItemActive: { opacity: 1 },
  navLabel: { fontSize: 11, fontFamily: 'Inter_500Medium', color: COLORS.muted },
  navLabelActive: { color: COLORS.fg },
});
