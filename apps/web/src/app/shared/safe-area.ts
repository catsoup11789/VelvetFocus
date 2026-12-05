export function safeAreaInsets(): { top: number; right: number; bottom: number; left: number } {
  const style = getComputedStyle(document.body);
  return {
    top: parseFloat(style.paddingTop),
    right: parseFloat(style.paddingRight),
    bottom: parseFloat(style.paddingBottom),
    left: parseFloat(style.paddingLeft),
  };
}
