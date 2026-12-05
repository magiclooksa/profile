import { describe, expect, it } from 'vitest';
import {
  containerId, EVENTS_SCRIPT, gtagSnippet, gtmNoscript, gtmSnippet, measurementId, metaPixelId, tiktokPixelId, trackingTags,
} from './analytics';

describe('Google Analytics and Tag Manager', () => {
  it('is off while the ID is the placeholder or invalid', () => {
    expect(measurementId('G-XXXXXXXXXX')).toBeNull();
    expect(measurementId('')).toBeNull();
    expect(measurementId(null)).toBeNull();
    expect(measurementId('UA-12345-1')).toBeNull();
    expect(measurementId('G-1"><script>')).toBeNull();
    expect(containerId('GTM-XXXXXXX')).toBeNull();
    expect(containerId('GTM-1"><script>')).toBeNull();
  });

  it('accepts GA4 and GTM IDs', () => {
    expect(measurementId(' g-ab12cd34ef ')).toBe('G-AB12CD34EF');
    expect(containerId('gtm-ab12cd3')).toBe('GTM-AB12CD3');
  });

  it('writes the snippets for the IDs', () => {
    expect(gtagSnippet('G-AB12CD34EF')).toContain("gtag('config','G-AB12CD34EF')");
    expect(gtmSnippet('GTM-AB12CD3')).toContain("'dataLayer','GTM-AB12CD3'");
    expect(gtmNoscript('GTM-AB12CD3')).toContain('ns.html?id=GTM-AB12CD3');
  });

  it('prefers GTM, and loads GA4 directly only without it', () => {
    const gtm = trackingTags({ gtm: 'GTM-AB12CD3', ga4: 'G-AB12CD34EF' });
    expect(gtm?.head).toContain('gtm.js');
    expect(gtm?.head).not.toContain('gtag/js');
    expect(gtm?.body).toContain('ns.html');
    const ga4 = trackingTags({ gtm: null, ga4: 'G-AB12CD34EF' });
    expect(ga4?.head).toContain('gtag/js?id=G-AB12CD34EF');
    expect(ga4?.head).toContain('mlUseGtag=true');
    expect(trackingTags({ gtm: null, ga4: null })).toBeNull();
  });

  it('tracks calls, WhatsApp, directions and the quote form', () => {
    for (const name of ['click_call', 'click_whatsapp', 'click_directions', 'generate_lead']) expect(EVENTS_SCRIPT).toContain(name);
  });

  it('accepts Meta and TikTok pixel IDs and rejects anything else', () => {
    expect(metaPixelId(' 1460606668946446 ')).toBe('1460606668946446');
    expect(metaPixelId('146060"><script>')).toBeNull();
    expect(metaPixelId(null)).toBeNull();
    expect(tiktokPixelId('dc7td3jc77u8pro9odo0')).toBe('DC7TD3JC77U8PRO9ODO0');
    expect(tiktokPixelId("DC7');alert(1)//")).toBeNull();
  });

  it('adds the Meta and TikTok pixels alongside Google, and on their own', () => {
    const all = trackingTags({ gtm: null, ga4: 'G-AB12CD34EF', meta: '1460606668946446', tiktok: 'DC7TD3JC77U8PRO9ODO0' });
    expect(all?.head).toContain('gtag/js?id=G-AB12CD34EF');
    expect(all?.head).toContain("fbq('init','1460606668946446')");
    expect(all?.head).toContain("ttq.load('DC7TD3JC77U8PRO9ODO0')");
    expect(all?.body).toContain('facebook.com/tr?id=1460606668946446');
    const pixels = trackingTags({ gtm: null, ga4: null, meta: '1460606668946446', tiktok: null });
    expect(pixels?.head).toContain('fbevents.js');
    expect(pixels?.head).toContain('w.mlTrack=send');
  });

  it('sends the lead events to the pixels as standard events', () => {
    for (const name of ["'Contact'", "'Lead'", "'SubmitForm'", 'w.fbq(', 'w.ttq.track(']) expect(EVENTS_SCRIPT).toContain(name);
  });
});
