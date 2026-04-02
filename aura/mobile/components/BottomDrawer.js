import React, { useRef, useEffect, useCallback, useState, useMemo } from 'react';
import {
  View,
  Modal,
  Animated,
  PanResponder,
  TouchableWithoutFeedback,
  StyleSheet,
  Dimensions,
} from 'react-native';

const SCREEN_HEIGHT = Dimensions.get('window').height;
const DISMISS_THRESHOLD = 80;

export default function BottomDrawer({ visible, onClose, height = 0.9, children }) {
  const drawerHeight = SCREEN_HEIGHT * height;
  const overlay = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(SCREEN_HEIGHT)).current;
  const [modalVisible, setModalVisible] = useState(false);
  const closeRef = useRef(null);

  const open = useCallback(() => {
    setModalVisible(true);
    overlay.setValue(0);
    translateY.setValue(SCREEN_HEIGHT);
    Animated.parallel([
      Animated.timing(overlay, { toValue: 1, duration: 250, useNativeDriver: true }),
      Animated.spring(translateY, { toValue: 0, tension: 65, friction: 11, useNativeDriver: true }),
    ]).start();
  }, [overlay, translateY]);

  const close = useCallback(() => {
    Animated.parallel([
      Animated.timing(overlay, { toValue: 0, duration: 180, useNativeDriver: true }),
      Animated.spring(translateY, { toValue: SCREEN_HEIGHT, tension: 65, friction: 11, useNativeDriver: true }),
    ]).start(() => {
      setModalVisible(false);
      onClose();
    });
  }, [overlay, translateY, onClose]);

  closeRef.current = close;

  useEffect(() => {
    if (visible) open();
  }, [visible, open]);

  const panResponder = useMemo(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 5,
      onPanResponderMove: (_, g) => {
        if (g.dy > 0) {
          translateY.setValue(g.dy);
          overlay.setValue(1 - (g.dy / drawerHeight) * 0.6);
        }
      },
      onPanResponderRelease: (_, g) => {
        if (g.dy > DISMISS_THRESHOLD || g.vy > 0.4) {
          closeRef.current?.();
        } else {
          Animated.parallel([
            Animated.spring(translateY, { toValue: 0, tension: 120, friction: 12, useNativeDriver: true }),
            Animated.timing(overlay, { toValue: 1, duration: 150, useNativeDriver: true }),
          ]).start();
        }
      },
    }),
  [translateY, overlay, drawerHeight]);

  return (
    <Modal visible={modalVisible} transparent animationType="none" onRequestClose={close}>
      <View style={styles.wrapper}>
        <TouchableWithoutFeedback onPress={close}>
          <Animated.View style={[styles.overlay, { opacity: overlay }]} />
        </TouchableWithoutFeedback>

        <Animated.View style={[styles.drawer, { height: drawerHeight, transform: [{ translateY }] }]}>
          {/* Handle area — swipe target */}
          <View {...panResponder.panHandlers} style={styles.handleZone}>
            <View style={styles.handle} />
          </View>
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrapper: { flex: 1, justifyContent: 'flex-end' },
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(15, 23, 42, 0.4)' },
  drawer: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: 34,
  },
  handleZone: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 10,
  },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(148, 163, 184, 0.3)' },
});
