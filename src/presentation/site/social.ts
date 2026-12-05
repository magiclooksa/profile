/**
 * The official social accounts, as icon links in the footer. Shared by the inner pages (built as
 * text by tooling/vite/site.ts) and the home page (drawn by components/Footer.ts), so both match.
 *
 * The links come from public/data/contact.json → "social". A network is recognised from its link;
 * a link to a network not listed here is left out rather than shown without an icon.
 */

export interface SocialLink {
  readonly network: SocialNetwork;
  /** Visible name for screen readers, e.g. "إنستقرام". */
  readonly label: string;
  readonly href: string;
}

type SocialNetwork = 'instagram' | 'tiktok' | 'snapchat' | 'facebook' | 'x' | 'youtube';

interface Network { readonly label: string; readonly host: RegExp; readonly svg: string }

/** Line icons on a 24 grid, drawn in the site's own stroke style (stroke: currentColor). */
const NETWORKS: Record<SocialNetwork, Network> = {
  instagram: {
    label: 'إنستقرام',
    host: /(^|\.)instagram\.com$/,
    svg: '<rect x="3.500" y="3.500" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="3.900"/><circle cx="17.200" cy="6.800" r=".9" fill="currentColor" stroke="none"/>',
  },
  tiktok: {
    label: 'تيك توك',
    host: /(^|\.)tiktok\.com$/,
    svg: '<path d="M13.200 3.500v11.300a3.300 3.300 0 1 1-3.300-3.300"/><path d="M13.200 3.500c.4 2.700 2.300 4.500 5.300 4.700"/>',
  },
  snapchat: {
    label: 'سناب شات',
    host: /(^|\.)snapchat\.com$/,
    svg: '<path d="M12 3.500c-2.800 0-4.700 2-4.700 4.900v2.100l-1.600.4c-.5.100-.5.700 0 .9l1.200.5c-.5 1.500-1.700 2.800-3.300 3.400-.3.100-.3.500 0 .7l1.600.6.4 1.300 1.700-.1c.8 0 1.500.5 2.300 1 .8.6 1.600.8 2.400.8s1.600-.2 2.400-.8c.8-.5 1.500-1 2.300-1l1.700.1.4-1.300 1.600-.6c.3-.2.3-.6 0-.7-1.600-.6-2.800-1.900-3.300-3.400l1.200-.5c.5-.2.5-.8 0-.9l-1.600-.4V8.400c0-2.900-1.900-4.900-4.700-4.900Z"/>',
  },
  facebook: {
    label: 'فيسبوك',
    host: /(^|\.)(facebook\.com|fb\.com)$/,
    svg: '<circle cx="12" cy="12" r="8.500"/><path d="M15.300 8.200h-1.400a2 2 0 0 0-2 2v10.300"/><path d="M9.300 12.800h5.200"/>',
  },
  x: {
    label: 'إكس',
    host: /(^|\.)(x\.com|twitter\.com)$/,
    svg: '<path d="M4.500 4.500 19.500 19.500M19.500 4.500 4.500 19.500"/>',
  },
  youtube: {
    label: 'يوتيوب',
    host: /(^|\.)(youtube\.com|youtu\.be)$/,
    svg: '<rect x="3" y="6" width="18" height="12" rx="4"/><path d="m10.500 9.500 4 2.500-4 2.500Z"/>',
  },
};

/** The order the icons appear in, whatever the order of the data. */
const ORDER = Object.keys(NETWORKS) as SocialNetwork[];

function networkOf(href: string): SocialNetwork | null {
  let host: string;
  try {
    const url = new URL(href);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    host = url.hostname.toLowerCase();
  } catch {
    return null;
  }
  return ORDER.find((n) => NETWORKS[n].host.test(host)) ?? null;
}

/** The recognised accounts among the links, one per network, in the fixed order. */
export function socialLinks(urls: readonly string[] | null | undefined): SocialLink[] {
  const found = new Map<SocialNetwork, string>();
  for (const raw of urls ?? []) {
    const href = raw.trim();
    const network = networkOf(href);
    if (network && !found.has(network)) found.set(network, href);
  }
  return ORDER.filter((n) => found.has(n)).map((n) => ({ network: n, label: NETWORKS[n].label, href: found.get(n)! }));
}

/** The icon's inner SVG markup (trusted, from this file). */
export const socialIcon = (network: SocialNetwork): string =>
  `<svg class="social-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${NETWORKS[network].svg}</svg>`;
