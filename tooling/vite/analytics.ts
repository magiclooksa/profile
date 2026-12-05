/**
 * Tracking: Google Tag Manager (or GA4 directly while there is no GTM container), the Meta and
 * TikTok pixels, plus the lead events the SEO brief asks for, on every page the build writes
 * except the dashboard.
 *
 * ┌──────────────────────────────────────────────────────────────────────────────────────────┐
 * │  المعرّفات في public/data/seo.json (تُعدّل من لوحة التحكم):                                 │
 * │    gtmId  مثل GTM-ABC1234  → يُركّب Google Tag Manager ويُدار GA4 من داخله                    │
 * │    ga4Id  مثل G-ABC123     → يُستخدم مباشرة فقط ما دام gtmId فارغًا                           │
 * │    metaPixelId    مثل 1460606668946446      → Meta Pixel (فيسبوك وإنستقرام)                 │
 * │    tiktokPixelId  مثل DC7TD3JC77U8PRO9ODO0  → TikTok Pixel                                 │
 * └──────────────────────────────────────────────────────────────────────────────────────────┘
 *
 * The GTM_ID, GA_MEASUREMENT_ID, META_PIXEL_ID and TIKTOK_PIXEL_ID environment variables override
 * the data file.
 *
 * Events (sent to the dataLayer for GTM, or straight to GA4 through gtag):
 *   click_call        a tel: link
 *   click_whatsapp    a wa.me / WhatsApp link
 *   generate_lead     the quote form is sent
 *   click_directions  a Google Maps link
 * Each carries page_location, page_title and link_url. Register the first three as Key events in GA4.
 * The pixels get each one as a standard event too:
 *   click_call, click_whatsapp → Meta "Contact",      TikTok "Contact"
 *   generate_lead              → Meta "Lead",         TikTok "SubmitForm"
 *   click_directions           → Meta "FindLocation", TikTok "ClickButton"
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import type { Plugin } from 'vite';

/** The GA4 property used before seo.json had its own field. */
export const GA_MEASUREMENT_ID = 'G-KMMYNYBGPG';

/** Pages that are not tracked: the content dashboard (behind a password, not for visitors). */
const UNTRACKED = new Set(['dashboard.html']);

const VALID_GA4 = /^G-[A-Z0-9]{4,}$/;
const VALID_GTM = /^GTM-[A-Z0-9]{4,}$/;
const VALID_META = /^[0-9]{10,20}$/;
const VALID_TIKTOK = /^[A-Z0-9]{10,30}$/;

const pick = (value: string | null | undefined, valid: RegExp, placeholder: string): string | null => {
  const id = (value ?? '').trim().toUpperCase();
  return valid.test(id) && id !== placeholder ? id : null;
};

/** A GA4 ID, or null while it is still the placeholder or not a GA4 ID. */
export const measurementId = (value: string | null | undefined): string | null => pick(value, VALID_GA4, 'G-XXXXXXXXXX');

/** A GTM container ID, or null while it is still the placeholder or not a GTM ID. */
export const containerId = (value: string | null | undefined): string | null => pick(value, VALID_GTM, 'GTM-XXXXXXX');

/** A Meta Pixel ID (digits), or null when empty or invalid. */
export const metaPixelId = (value: string | null | undefined): string | null => pick(value, VALID_META, '');

/** A TikTok Pixel ID, or null when empty or invalid. */
export const tiktokPixelId = (value: string | null | undefined): string | null => pick(value, VALID_TIKTOK, '');

/** The base code Meta gives for a pixel (the <noscript> image goes in <body>, see metaNoscript). */
export const metaSnippet = (id: string): string => [
  '<!-- Meta Pixel Code -->',
  `<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${id}');fbq('track','PageView');</script>`,
  '<!-- End Meta Pixel Code -->',
].join('\n    ');

export const metaNoscript = (id: string): string =>
  `<noscript><img height="1" width="1" style="display:none" alt="" src="https://www.facebook.com/tr?id=${id}&ev=PageView&noscript=1"></noscript>`;

/** The base code TikTok gives for a pixel. */
export const tiktokSnippet = (id: string): string => [
  '<!-- TikTok Pixel Code -->',
  `<script>!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js",o=n&&n.partner;ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=r,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};n=document.createElement("script");n.type="text/javascript",n.async=!0,n.src=r+"?sdkid="+e+"&lib="+t;e=document.getElementsByTagName("script")[0];e.parentNode.insertBefore(n,e)};ttq.load('${id}');ttq.page();}(window,document,'ttq');</script>`,
  '<!-- TikTok Pixel Code End -->',
].join('\n    ');

/** The gtag.js snippet Google gives for a GA4 property. */
export const gtagSnippet = (id: string): string => [
  '<!-- Google tag (gtag.js) -->',
  `<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>`,
  `<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${id}');</script>`,
].join('\n    ');

/** The head snippet Google gives for a GTM container. */
export const gtmSnippet = (id: string): string => [
  '<!-- Google Tag Manager -->',
  `<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${id}');</script>`,
  '<!-- End Google Tag Manager -->',
].join('\n    ');

/** The <noscript> part GTM asks for right after <body>. */
export const gtmNoscript = (id: string): string =>
  `<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${id}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>`;

/**
 * Lead events, by event delegation so links drawn later by scripts count too. With GTM the events
 * go to the dataLayer (one "Custom event" trigger per name); without it, straight to GA4.
 */
export const EVENTS_SCRIPT = `<script>(function(){var w=window,d=document;w.dataLayer=w.dataLayer||[];
var FB={click_call:'Contact',click_whatsapp:'Contact',generate_lead:'Lead',click_directions:'FindLocation'};
var TT={click_call:'Contact',click_whatsapp:'Contact',generate_lead:'SubmitForm',click_directions:'ClickButton'};
function send(name,url){var p={page_location:location.href,page_title:d.title,link_url:url||''};
if(w.mlUseGtag&&typeof w.gtag==='function'){w.gtag('event',name,p);}else{p.event=name;w.dataLayer.push(p);}
try{if(FB[name]&&typeof w.fbq==='function')w.fbq('track',FB[name],{content_name:name});
if(TT[name]&&w.ttq&&typeof w.ttq.track==='function')w.ttq.track(TT[name],{content_name:name});}catch(err){}}
d.addEventListener('click',function(e){var a=e.target&&e.target.closest?e.target.closest('a[href]'):null;if(!a)return;var h=a.getAttribute('href')||'';
if(/^tel:/i.test(h))send('click_call',h);
else if(/(wa\\.me|api\\.whatsapp\\.com|whatsapp:)/i.test(h))send('click_whatsapp',h);
else if(/(maps\\.app\\.goo\\.gl|google\\.[a-z.]+\\/maps|goo\\.gl\\/maps)/i.test(h))send('click_directions',h);},true);
d.addEventListener('submit',function(e){var f=e.target;if(f&&f.id==='quote-form')send('generate_lead',f.getAttribute('data-whatsapp')?'whatsapp':'');},true);
w.mlTrack=send;})();</script>`;

export interface TrackingIds {
  readonly gtm: string | null;
  readonly ga4: string | null;
  readonly meta?: string | null;
  readonly tiktok?: string | null;
}

/** The IDs from the environment, else from seo.json, else the original GA4 property. */
export function trackingIds(root?: string): TrackingIds {
  let data: { gtmId?: string | null; ga4Id?: string | null; metaPixelId?: string | null; tiktokPixelId?: string | null } = {};
  const file = root ? resolve(root, 'public/data/seo.json') : null;
  if (file && existsSync(file)) data = JSON.parse(readFileSync(file, 'utf8')) as typeof data;
  return {
    gtm: containerId(process.env.GTM_ID ?? data.gtmId),
    ga4: measurementId(process.env.GA_MEASUREMENT_ID ?? data.ga4Id ?? GA_MEASUREMENT_ID),
    meta: metaPixelId(process.env.META_PIXEL_ID ?? data.metaPixelId),
    tiktok: tiktokPixelId(process.env.TIKTOK_PIXEL_ID ?? data.tiktokPixelId),
  };
}

/** What goes at the top of <head> and right after <body> for the given IDs. */
export function trackingTags(ids: TrackingIds): { head: string; body: string } | null {
  const head: string[] = [];
  const body: string[] = [];
  if (ids.gtm) {
    head.push(gtmSnippet(ids.gtm));
    body.push(gtmNoscript(ids.gtm));
  } else if (ids.ga4) {
    head.push(gtagSnippet(ids.ga4), '<script>window.mlUseGtag=true</script>');
  }
  if (ids.meta) {
    head.push(metaSnippet(ids.meta));
    body.push(metaNoscript(ids.meta));
  }
  if (ids.tiktok) head.push(tiktokSnippet(ids.tiktok));
  if (head.length === 0) return null;
  head.push(EVENTS_SCRIPT);
  return { head: head.join('\n    '), body: body.join('\n    ') };
}

/** Adds the tags to every page the build writes. */
export function analyticsPlugin(root?: string): Plugin {
  return {
    name: 'magic-look:analytics',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const tags = trackingTags(trackingIds(root));
        if (!tags || UNTRACKED.has(basename(ctx.filename)) || html.includes('w.mlTrack=send')) return html;
        const out = html.replace(/<head([^>]*)>/i, (tag) => `${tag}\n    ${tags.head}`);
        return tags.body ? out.replace(/<body([^>]*)>/i, (tag) => `${tag}\n    ${tags.body}`) : out;
      },
    },
  };
}
