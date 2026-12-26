import { describe, expect, it } from 'vitest';
import { hostOrUrl, webHost } from '../url-host';

describe('webHost', () => {
  it('names web pages without www.', () => {
    expect(webHost('https://www.example.com/a?b')).toBe('example.com');
    expect(webHost('http://docs.example.com:8080/')).toBe('docs.example.com');
  });

  it('has no host for browser pages, broken URLs and missing ones', () => {
    expect(webHost('chrome://settings')).toBeNull();
    expect(webHost('not a url')).toBeNull();
    expect(webHost(undefined)).toBeNull();
  });
});

describe('hostOrUrl', () => {
  it('names any URL by its host and shows the text when it is not a URL', () => {
    expect(hostOrUrl('https://www.example.com/a')).toBe('example.com');
    expect(hostOrUrl('chrome://settings')).toBe('settings');
    expect(hostOrUrl('not a url')).toBe('not a url');
  });
});
