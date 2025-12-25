/**
 * Darkens a hex color by a specified factor
 * @param color - The hex color to darken (e.g., 0xFF0000)
 * @param factor - Amount to darken (0-1, where 0.3 means 30% darker)
 * @returns The darkened hex color
 */
export function darkenColor(color: number, factor: number = 0.3): number {
  // Extract RGB components
  const r = (color >> 16) & 0xFF;
  const g = (color >> 8) & 0xFF;
  const b = color & 0xFF;

  // Darken each component
  const newR = Math.floor(r * (1 - factor));
  const newG = Math.floor(g * (1 - factor));
  const newB = Math.floor(b * (1 - factor));

  // Combine back into hex
  return (newR << 16) | (newG << 8) | newB;
}
