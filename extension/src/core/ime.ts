interface KeyLike {
  isComposing?: boolean;
  keyCode?: number;
}

/**
 * True while an IME (Japanese, Chinese, ...) owns the key: the Enter that confirms a conversion,
 * the Escape that cancels it, the arrows that pick a candidate. Text inputs must leave these keys
 * alone, or confirming 「検索」 would already run the search. Chrome marks such keys isComposing;
 * keyCode 229 also covers the confirming keydown that some IMEs send after compositionend.
 * Takes a DOM event or a React one (its nativeEvent).
 */
export function isImeComposing(e: KeyLike | { nativeEvent: KeyLike }): boolean {
  const key = 'nativeEvent' in e ? e.nativeEvent : e;
  return key.isComposing === true || key.keyCode === 229;
}
