// Existing company defaults continue to use the console theme. Authored colours stay unchanged in customer content.
const defaults = new Set(['#2457d6', '#275ff0', '#1f5c4a', '#16624f']);

function luminance([r, g, b]: number[]) {
  const linear = (channel: number) => channel / 255 <= .04045 ? channel / 255 / 12.92 : ((channel / 255 + .055) / 1.055) ** 2.4;
  return .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b);
}

/** Keep the hue while darkening for pale surfaces and lightening for dark surfaces. */
function adjusted(rgb: number[], dark: boolean) {
  for (let step = 0; step <= 100; step++) {
    const next = rgb.map(value => Math.round(value + ((dark ? 255 : 0) - value) * step / 100));
    if (dark ? luminance(next) >= .49 : luminance(next) <= .118) {
      return '#' + next.map(value => value.toString(16).padStart(2, '0')).join('');
    }
  }
  return dark ? '#ffffff' : '#000000';
}

export function workspaceColours(accent: string | undefined) {
  const hex = accent?.toLowerCase().trim() ?? '';
  if (!/^#[0-9a-f]{6}$/.test(hex) || defaults.has(hex)) return { light: '#16624f', dark: '#81d7b9', theme: true };
  const rgb = [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16));
  return { light: adjusted(rgb, false), dark: adjusted(rgb, true), theme: false };
}
