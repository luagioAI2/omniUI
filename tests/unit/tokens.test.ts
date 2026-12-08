import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { TokenResolver, baseTokens, defineTokens } from '@omniui/core';

describe('TokenResolver', () => {
  it('resolves a colour for both schemes', () => {
    const resolver = new TokenResolver();
    const light = resolver.color('accent', 'light');
    const dark = resolver.color('accent', 'dark');

    assert.equal(typeof light, 'string');
    assert.equal(typeof dark, 'string');
    // If these were equal the scheme switch would be a no-op, which is exactly
    // the bug dark mode always has.
    assert.notEqual(light, dark);
  });

  it('warns once per unknown colour and returns undefined', () => {
    const resolver = new TokenResolver();
    assert.equal(resolver.color('accent-deepest', 'light'), undefined);
    assert.equal(resolver.color('accent-deepest', 'dark'), undefined);
    assert.equal(resolver.warnings.length, 1);
    assert.match(resolver.warnings[0] ?? '', /unknown colour token "accent-deepest"/);
  });

  it('treats a missing name as "no opinion", not as an error', () => {
    const resolver = new TokenResolver();
    assert.equal(resolver.color(undefined, 'light'), undefined);
    assert.equal(resolver.length(undefined), undefined);
    assert.deepEqual(resolver.warnings, []);
  });

  it('resolves lengths across every numeric category', () => {
    const resolver = new TokenResolver();
    assert.equal(resolver.length('space-16'), 16);
    assert.equal(resolver.length('radius-pill'), 999);
    assert.equal(resolver.length('size-control'), 44);
    assert.equal(resolver.length('stroke-hairline'), 0.5);
    assert.deepEqual(resolver.warnings, []);
  });

  it('passes raw numbers through so callers can opt out of tokens', () => {
    const resolver = new TokenResolver();
    assert.equal(resolver.length(13), 13);
    assert.deepEqual(resolver.warnings, []);
  });

  it('uses the fallback for an unknown length', () => {
    const resolver = new TokenResolver();
    assert.equal(resolver.length('space-15', 12), 12);
    assert.equal(resolver.warnings.length, 1);
  });

  it('falls back to the body text style for an unknown font', () => {
    const resolver = new TokenResolver();
    const fallback = resolver.font('nope');
    assert.equal(fallback.size, baseTokens.font['body']?.size);
    assert.equal(resolver.warnings.length, 1);
  });

  it('resolves opacity and shadow', () => {
    const resolver = new TokenResolver();
    assert.equal(resolver.opacity('opacity-disabled'), 0.4);
    assert.equal(resolver.shadow('shadow-none'), 'none');
    assert.equal(resolver.opacity('opacity-nope'), undefined);
    assert.equal(resolver.shadow('shadow-nope'), undefined);
    assert.equal(resolver.warnings.length, 2);
  });
});

describe('defineTokens', () => {
  it('merges overrides per category without dropping the rest', () => {
    const tokens = defineTokens({ color: { accent: { light: '#f00', dark: '#900' } } });

    assert.equal(tokens.color['accent']?.light, '#f00');
    // Untouched siblings survive the merge.
    assert.equal(tokens.color['bg-page']?.light, baseTokens.color['bg-page']?.light);
    assert.equal(tokens.space['space-16'], 16);
  });

  it('never mutates the shared base table', () => {
    const before = baseTokens.color['accent']?.light;
    defineTokens({ color: { accent: { light: '#123456', dark: '#654321' } } });
    assert.equal(baseTokens.color['accent']?.light, before);
  });

  it('lets an app add a brand-new token', () => {
    const tokens = defineTokens({ size: { 'size-hero': 168 } });
    assert.equal(new TokenResolver(tokens).length('size-hero'), 168);
  });
});
