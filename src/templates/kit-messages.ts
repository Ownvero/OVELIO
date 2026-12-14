import { findTemplate } from './email';
import { button, column, email, footer, header, heading, section, text } from './email/shared';
import { industryPacks } from './industries';
import type { StarterKit } from './kits';
import { placeholder } from './placeholders';

/** The gallery is also used for prospecting. Do not send its prospecting
 * copy to an existing subscriber. Keep the source key for attribution. */
export function kitMessage(kit: StarterKit, index: number) {
  const base = findTemplate(kit.emails[index].templateKey);
  if (!base) throw new Error('The email template is unavailable.');
  const pack = industryPacks.find(item => item.key === kit.industry)!;
  const message = (subject: string, intro: string, detail: string, action: string) => ({
    ...base, subject, preheader: intro,
    mjml: email(header('[[brand.name]]') + section(column(
      heading(subject) + text('Hi {{contact.first_name | there}},') + text(intro)
      + text(placeholder(detail, 'Replace with confirmed details for your audience'))
      + button(action))) + footer()),
  });
  switch (kit.type) {
    case 'bookings':
      return index === 0
        ? message('Thank you for your time', 'Here are the next steps after your appointment.', 'Add the agreed next steps and a contact for questions.', 'View next steps')
        : message('How did your appointment go?', 'We welcome your feedback on your recent appointment.', 'Explain how feedback will be used and who can see it.', 'Share feedback');
    case 'event':
      if (!index) return message('We received your registration', 'Thank you for registering for ' + pack.event.name + '.', 'Add the confirmed date, time zone, venue and joining instructions.', 'View event details');
      break;
    case 'product-launch':
      if (!index) return message('You are on the waitlist', 'Thank you for joining the waitlist for ' + pack.launch.name + '.', 'Explain when to expect an update and how to leave the list.', 'View launch details');
      break;
    case 'newsletter-growth':
      if (!index) return message('Welcome to our newsletter', 'Thank you for subscribing to [[brand.name]].', 'Describe the topics and how often you will write.', 'Explore past editions');
      break;
    case 'lead-generation':
    case 'service-promotion':
      if (!index) return message('We received your enquiry', 'Thanks for getting in touch with [[brand.name]].', 'Explain who will respond, when and how to contact the team.', 'Contact our team');
      break;
  }
  return base;
}
