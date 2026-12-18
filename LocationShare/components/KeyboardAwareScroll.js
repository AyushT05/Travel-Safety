// A ScrollView that keeps the field you are typing in visible above the on-screen keyboard.
//
// WHY: on Android 15+ (and any build with edge-to-edge on) the window is NOT resized when the keyboard opens, so
// `softwareKeyboardLayoutMode: "resize"` does nothing and a plain KeyboardAvoidingView (iOS-only 'padding' in this app)
// does nothing either: the keyboard simply covers the bottom of the screen. Here we measure how much of THIS scroll view
// the keyboard really covers, add exactly that much space at the bottom (so the last field can scroll up), and scroll the
// focused input into view. If the OS did resize the window, the measured overlap is 0 and nothing is double-counted.
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { View, ScrollView, Keyboard, Platform, StyleSheet, TextInput as RNTextInput } from 'react-native';

const MARGIN = 24; // breathing room between the field and the top of the keyboard

export default function KeyboardAwareScroll({ children, contentContainerStyle, scrollRef, style, ...rest }) {
  const innerRef = useRef(null);
  const wrapRef = useRef(null);
  const yRef = useRef(0);
  const [overlap, setOverlap] = useState(0);
  const setRefs = useCallback((r) => {
    innerRef.current = r;
    if (typeof scrollRef === 'function') scrollRef(r); else if (scrollRef) scrollRef.current = r;
  }, [scrollRef]);

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const reveal = (kbTop) => {
      const input = RNTextInput.State?.currentlyFocusedInput?.();
      if (!input?.measureInWindow) return;
      input.measureInWindow((_x, iy, _w, ih) => {
        const bottom = iy + ih + MARGIN;
        if (bottom > kbTop) innerRef.current?.scrollTo({ y: Math.max(0, yRef.current + (bottom - kbTop)), animated: true });
      });
    };

    const onShow = (e) => {
      const kbTop = e?.endCoordinates?.screenY ?? 0;
      if (!wrapRef.current?.measureInWindow) return;
      wrapRef.current.measureInWindow((_x, wy, _w, h) => {
        setOverlap(Math.max(0, Math.round(wy + h - kbTop)));
        // wait one frame so the extra bottom space exists before we scroll into it
        setTimeout(() => reveal(kbTop), 80);
      });
    };
    const onHide = () => setOverlap(0);

    const a = Keyboard.addListener(showEvt, onShow);
    const b = Keyboard.addListener(hideEvt, onHide);
    return () => { a.remove(); b.remove(); };
  }, []);

  const flat = StyleSheet.flatten(contentContainerStyle) || {};
  const base = typeof flat.paddingBottom === 'number' ? flat.paddingBottom : (typeof flat.padding === 'number' ? flat.padding : 0);

  return (
    <View ref={wrapRef} collapsable={false} style={[{ flex: 1 }, style]}>
      <ScrollView
        ref={setRefs}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={(e) => { yRef.current = e.nativeEvent.contentOffset.y; rest.onScroll?.(e); }}
        {...rest}
        contentContainerStyle={[flat, { paddingBottom: base + overlap }]}
      >
        {children}
      </ScrollView>
    </View>
  );
}
