import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../context/ThemeContext';

export default function AuthAtmosphere() {
  const { isDark } = useTheme();
  const drift = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(drift, {
          toValue: 1,
          duration: 9000,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(drift, {
          toValue: 0,
          duration: 9000,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [drift]);

  const orbShift = drift.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 18],
  });

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={isDark ? ['#05070C', '#0A1220', '#071018'] : ['#F7F8FA', '#EEF4F8', '#F8FBFC']}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Animated.View
        style={[
          styles.orb,
          styles.orbSky,
          {
            backgroundColor: isDark ? 'rgba(56, 189, 248, 0.16)' : 'rgba(28, 115, 180, 0.10)',
            transform: [{ translateY: orbShift }],
          },
        ]}
      />
      <Animated.View
        style={[
          styles.orb,
          styles.orbEmerald,
          {
            backgroundColor: isDark ? 'rgba(80, 200, 120, 0.10)' : 'rgba(80, 200, 120, 0.08)',
            transform: [{ translateY: Animated.multiply(orbShift, -1) }],
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  orb: {
    position: 'absolute',
    borderRadius: 999,
  },
  orbSky: {
    width: 280,
    height: 280,
    top: -80,
    right: -70,
  },
  orbEmerald: {
    width: 240,
    height: 240,
    bottom: -60,
    left: -80,
  },
});
