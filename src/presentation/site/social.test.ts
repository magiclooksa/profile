import { describe, expect, it } from 'vitest';
import { socialIcon, socialLinks } from './social';

describe('social links', () => {
  it('recognises the networks from their links, in a fixed order, one per network', () => {
    const links = socialLinks([
      'https://www.facebook.com/majiclook',
      'https://www.tiktok.com/@majiclook',
      'https://www.snapchat.com/add/majiclook',
      'https://instagram.com/majiclook',
      'https://www.instagram.com/someone-else',
    ]);
    expect(links.map((l) => l.network)).toEqual(['instagram', 'tiktok', 'snapchat', 'facebook']);
    expect(links[0]?.href).toBe('https://instagram.com/majiclook');
  });

  it('leaves out unknown sites and unsafe links', () => {
    expect(socialLinks(['javascript:alert(1)', 'https://example.com/x', 'not a url', 'https://evilinstagram.com/x'])).toEqual([]);
    expect(socialLinks(null)).toEqual([]);
  });

  it('draws an icon for each network', () => {
    expect(socialIcon('snapchat')).toContain('<svg class="social-ico"');
  });
});
