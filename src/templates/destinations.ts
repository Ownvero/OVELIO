// G11-31. These are draft fields. The publisher and mailer recognise the URL
// itself, even after an editor or HTML import removes all custom attributes.
export function sampleDestination(href: string) {
  const value = href.trim();
  if (/^\/?replace-link(?:[/?#]|$)/i.test(value)) return true;
  if (/^mailto:/i.test(value)) return sampleDestination('https://' + value.split('@').pop());
  if (!/^(?:https?:)?\/\//i.test(value)) return false;
  try {
    const url = new URL(value, 'https://local.invalid');
    return /(?:^|\.)(?:example\.(?:com|net|org)|example|invalid)\.?$/i.test(url.hostname)
      || /^\/replace-link(?:[/?#]|$)/i.test(url.pathname);
  } catch { return true; }
}

/** Only runs on our generated markup, before brand expansion. Logo, social,
 * website and unsubscribe links have their own bindings. Each action gets a
 * distinct address so updating one button never updates another by mistake. */
export function emailDestinations(mjml: string) {
  let index = 0;
  return mjml.replace(/href="\[\[brand\.website\]\]([^"]*)"/g, (_tag, suffix: string) =>
    `href="https://replace.invalid/action-${++index}${suffix}"`);
}

const alternatives: Record<string, string[]> = {
  product: ['features', 'products'], services: ['features'], reviews: ['testimonials'],
  customers: ['testimonials'], stories: ['testimonials'], approach: ['how-it-works'],
  process: ['how-it-works'], next: ['how-it-works'], menus: ['pricing'], tickets: ['pricing'],
  about: ['story'], story: ['about'], prices: ['pricing'], pricing: ['prices'],
};

/** Resolve after section selection and de-duplication. Never point an action at
 * an unrelated section just to satisfy the fragment check. Reusable sections
 * have no host yet, so keep their missing targets as editable link fields. */
export function pageDestinations(markup: string, standalone = false) {
  markup = markup.replace(/data-ownvero-crm-countdown="([^"]+)"/g, '$& data-ov-sample-countdown="$1"');
  const ids = new Set([...markup.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]));
  const form = markup.includes('data-ownvero-crm-form=""');
  let index = 0;
  if (form) {
    markup = markup.replace('data-ownvero-crm-form=""', 'id="response-form" data-ownvero-crm-form=""');
    ids.add('response-form');
  }
  return markup.replace(/<a\b[^>]*\shref="#([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (tag, fragment: string, body: string) => {
    const label = body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (fragment === 'top' && label === 'Back to the home page') fragment = 'home';
    if (!fragment && label === 'Contact') fragment = 'contact';
    const replace = (href: string) => tag.replace(/href="#[^"]*"/, `href="${href}"`);
    const target = [fragment, ...(alternatives[fragment] ?? [])].find(id => id && ids.has(id));
    if (target) return replace('#' + target);
    const action = /class="[^"]*\bovp-btn\b/.test(tag);
    if (form && ['register', 'apply', 'contact'].includes(fragment)) return replace('#response-form');
    if (action && fragment === 'contact' && ids.has('book')) return replace('#book');
    // Remove optional navigation and secondary shortcuts for omitted sections.
    if (!standalone && fragment && fragment !== 'home' && (!action || fragment === 'process' || fragment === 'services')) return '';
    const key = (label || fragment).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 42).replace(/-$/, '');
    return replace(`/replace-link/${key || 'destination'}-${++index}`);
  }).replace(/<nav\b[^>]*>\s*<\/nav>/g, '');
}
