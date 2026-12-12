import assert from 'node:assert/strict';
import { test } from 'node:test';
import { workspaceColours } from '../../src/components/brand-colours';

test('O3A-14 legacy defaults and invalid settings use the console theme', () => {
  for (const colour of ['#2457D6', '#275ff0', '#1f5c4a', undefined, 'url(example)', '#fff', '#ffffffff']) {
    assert.deepEqual(workspaceColours(colour), { light: '#16624f', dark: '#81d7b9', theme: true });
  }
});

test('O3A-14 custom accents retain contrast on both console surfaces', () => {
  function brightness(hex: string) {
    const rgb = hex.slice(1).match(/../g)!.map(c => parseInt(c, 16) / 255);
    return rgb.reduce((sum, x, i) => sum + [.2126, .7152, .0722][i] * (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4), .05);
  }
  for (const hex of ['#ffffff', '#000000', '#ffff00', '#7f22ce', '#0000ff', '#00ff00', '#ff0000', '#ff7daa', '#808080']) {
    const { light, dark, theme } = workspaceColours(hex);
    assert.equal(theme, false);
    assert.ok(brightness('#dcefe8') / brightness(light) >= 4.5);
    assert.ok(brightness(dark) / brightness('#224139') >= 4.5);
  }
  assert.equal(workspaceColours('#fff0aa').dark, '#fff0aa');
  assert.equal(workspaceColours('#0E0344').light, '#0e0344');
});
