import { z } from 'zod';
import { LEAD_SOURCES, type LeadSource, type Requirement } from '@estate/shared';
import { AiUnavailable, aiJson, gemini } from './client';
import { parseRequirement } from './requirement';

export type EnquiryContact = { name?: string; phone?: string; email?: string; source?: LeadSource };

const ContactOut = z.object({
  name: z.string().nullable().describe("The customer's name, as written"),
  phone: z.string().nullable().describe("The customer's mobile number, digits as written"),
  email: z.string().nullable(),
  source: z.enum(LEAD_SOURCES).nullable().describe('Where the enquiry came from: portal = 99acres, MagicBricks, Housing.com and similar'),
});

/**
 * A pasted WhatsApp message, call note or portal enquiry → the new lead's
 * contact details and what they want. Only stated facts are kept; the person
 * adding the lead checks every field before saving.
 */
export async function parseEnquiry(text: string): Promise<{ contact: EnquiryContact; requirement: Partial<Requirement>; mode: 'gemini' | 'offline' }> {
  const rules = contactFromRules(text);
  let contact = rules;
  let aiUsed = false;
  if (gemini()) {
    try {
      const o = await aiJson(ContactOut, [
        { text: `Read this enquiry that a salesperson pasted in and pick out the customer's contact details. Only include what is stated; use null otherwise.\n\nEnquiry: ${text}` },
      ]);
      const phone = o.phone && o.phone.replace(/\D/g, '').length >= 10 ? o.phone : undefined;
      const email = o.email && EMAIL.test(o.email) ? o.email : undefined;
      // Phone and e-mail are copied exactly by the rules; the AI adds the name and source the rules can miss.
      contact = clean({ name: o.name ?? rules.name, phone: rules.phone ?? phone, email: rules.email ?? email, source: o.source ?? rules.source });
      aiUsed = true;
    } catch (err) {
      if (!(err instanceof AiUnavailable)) throw err;
    }
  }
  const req = await parseRequirement(text);
  return { contact, requirement: req.requirement, mode: aiUsed || req.mode === 'gemini' ? 'gemini' : 'offline' };
}

const EMAIL = /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/;

const clean = (c: EnquiryContact): EnquiryContact => Object.fromEntries(Object.entries(c).filter(([, v]) => v)) as EnquiryContact;

/** The parts any pasted enquiry states plainly: a mobile number, an e-mail, a name after "I am", and the channel. */
export function contactFromRules(text: string): EnquiryContact {
  const t = text.toLowerCase();
  const c: EnquiryContact = {};
  const phone = text.match(/(?:\+?91[\s-]*)?\b[6-9]\d{4}[\s-]?\d{5}\b/);
  if (phone) c.phone = phone[0].trim();
  const email = text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/);
  if (email) c.email = email[0];
  const name =
    text.match(/\b(?:this is|i am|i'm|my name is|name\s*[:-])\s*((?:Mr\.?|Mrs\.?|Ms\.?|Dr\.?)?\s*[A-Z][a-zA-Z.]+(?:\s+[A-Z][a-zA-Z.]*){0,2})/i) ??
    text.match(/(?:^|\n)\s*(?:regards|thanks|thank you)[,\s]*\n\s*([A-Z][a-zA-Z.]+(?:\s+[A-Z][a-zA-Z.]*){0,2})\s*$/i);
  if (name) c.name = name[1].trim().replace(/\s+/g, ' ');
  if (/99\s?acres|magic\s?bricks|housing\.com|nobroker|square yards|commonfloor|\bportal\b/.test(t)) c.source = 'portal';
  else if (/whats\s?app/.test(t)) c.source = 'whatsapp';
  else if (/channel partner|\bbroker\b|\bagent\b/.test(t)) c.source = 'channel_partner';
  else if (/referr|referred by|my friend|recommended by/.test(t)) c.source = 'referral';
  else if (/walk(ed)?[\s-]?in|visited (your|the) (office|site)/.test(t)) c.source = 'walk_in';
  else if (/website|your site|online form|contact form/.test(t)) c.source = 'website';
  else if (/\b(ad|advert|campaign|facebook|instagram|google ads?)\b/.test(t)) c.source = 'campaign';
  else if (/\b(called|phone call|on the phone|rang)\b/.test(t)) c.source = 'phone';
  return c;
}
