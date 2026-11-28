/** Reserve readable UI space without squeezing the map on small or zoomed screens. */
export function mapPadding(width: number, height: number, focused: boolean) {
  if (focused)
    return {
      top: Math.min(110, height * 0.2),
      bottom: 55,
      left: 24,
      right: 64,
    };
  if (width >= 900)
    return {
      top: 105,
      bottom: 105,
      left: Math.min(390, width * 0.36),
      right: 80,
    };
  const short = height <= 520;
  return {
    top: short ? 80 : 145,
    bottom: short ? 110 : Math.min(225, height * 0.33),
    left: 18,
    right: 58,
  };
}
