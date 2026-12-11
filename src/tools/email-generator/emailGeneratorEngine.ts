export type EmailPurpose =
  | 'follow-up'
  | 'meeting'
  | 'status-update'
  | 'leave-request'
  | 'proposal'
  | 'apology'
  | 'thank-you'
  | 'invoice-reminder';

export type EmailTone = 'professional' | 'friendly' | 'concise' | 'formal' | 'persuasive';
export type EmailLength = 'short' | 'medium' | 'detailed';

export interface EmailGenerationInput {
  purpose: EmailPurpose;
  tone: EmailTone;
  length: EmailLength;
  recipient: string;
  sender: string;
  context: string;
  callToAction: string;
  variationSeed?: number;
}

export interface GeneratedEmailDraft {
  subjects: string[];
  body: string;
}

export const EMAIL_PURPOSES: Array<{ id: EmailPurpose; label: string; sampleContext: string; sampleCta: string }> = [
  {
    id: 'follow-up',
    label: 'Follow-Up',
    sampleContext: 'Following up on the security firewall upgrade quote shared last Tuesday.',
    sampleCta: 'Could you please confirm if your team needs any clarifications by Thursday?',
  },
  {
    id: 'meeting',
    label: 'Meeting Request',
    sampleContext: 'Align on Q1 delivery milestones and finalize the PDF automation workflow.',
    sampleCta: 'Are you available tomorrow at 11:00 AM IST or 3:30 PM IST for a 20-minute call?',
  },
  {
    id: 'status-update',
    label: 'Project Status Update',
    sampleContext: 'Completed OCR integration and image converter modules; final testing is underway.',
    sampleCta: 'Please review the staging build and share feedback before Friday.',
  },
  {
    id: 'leave-request',
    label: 'Leave / Out of Office',
    sampleContext: 'Requesting planned personal leave from 14 Dec to 16 Dec; urgent tasks handed over to Priya.',
    sampleCta: 'Kindly approve the leave request in the portal.',
  },
  {
    id: 'proposal',
    label: 'Client Proposal / Pitch',
    sampleContext: 'Offering an in-browser document & privacy suite with zero server hosting costs.',
    sampleCta: 'Would you be open to a quick 15-minute demo next week?',
  },
  {
    id: 'apology',
    label: 'Apology / Issue Resolution',
    sampleContext: 'Acknowledging yesterday’s delayed report delivery due to a data sync issue, now fully resolved.',
    sampleCta: 'Please find the corrected report attached and let us know if anything else is needed.',
  },
  {
    id: 'thank-you',
    label: 'Thank You / Appreciation',
    sampleContext: 'Thanking the engineering team for shipping the release ahead of schedule.',
    sampleCta: 'Looking forward to our next sprint together.',
  },
  {
    id: 'invoice-reminder',
    label: 'Payment / Invoice Reminder',
    sampleContext: 'Friendly reminder regarding Invoice #INV-2048 for November consulting services.',
    sampleCta: 'Please share the payment status or expected remittance date.',
  },
];

function extractTopicSnippet(context: string): string {
  const cleaned = context
    .replace(/^(following up on|regarding|about|requesting|offering|acknowledging|thanking)\s+/i, '')
    .replace(/[.!?]+$/, '')
    .trim();
  if (!cleaned) return 'our upcoming discussion';
  const words = cleaned.split(/\s+/).slice(0, 7).join(' ');
  return words.length < cleaned.length ? `${words}` : words;
}

function getGreeting(tone: EmailTone, recipient: string, seed: number): string {
  const name = recipient.trim();
  if (!name) {
    if (tone === 'formal') return 'Dear Sir/Madam,';
    if (tone === 'friendly') return seed % 2 === 0 ? 'Hi there,' : 'Hello!';
    return 'Hi Team,';
  }
  if (tone === 'formal') return `Dear ${name},`;
  if (tone === 'friendly') return seed % 2 === 0 ? `Hi ${name},` : `Hello ${name},`;
  if (tone === 'concise') return `Hi ${name},`;
  return `Dear ${name},`;
}

function getSignOff(tone: EmailTone, sender: string): string {
  const sig = sender.trim() || '[Your Name]';
  if (tone === 'formal') return `Yours sincerely,\n${sig}`;
  if (tone === 'friendly') return `Warm regards,\n${sig}`;
  if (tone === 'concise') return `Thanks,\n${sig}`;
  return `Best regards,\n${sig}`;
}

function getOpeningLine(purpose: EmailPurpose, tone: EmailTone, seed: number): string {
  const openers: Record<EmailPurpose, Record<EmailTone, string[]>> = {
    'follow-up': {
      professional: ['I hope this email finds you well. I am writing to follow up on the matter below.', 'I wanted to briefly check in regarding my previous note.'],
      friendly: ['Hope you are having a great week! Just checking in on this.', 'Hope all is well on your end—wanted to nudge this to the top of your inbox.'],
      concise: ['Quick follow-up on the item below:', 'Checking in for a quick update on this:'],
      formal: ['I am writing to kindly follow up on our recent correspondence.', 'Please allow me to follow up regarding the subject mentioned above.'],
      persuasive: ['I wanted to reconnect so we do not lose momentum on this opportunity.', 'Following up to help your team move forward smoothly on this initiative.'],
    },
    meeting: {
      professional: ['I would like to schedule a brief meeting to align on our next steps.', 'I hope you are well. Could we find some time to connect on the agenda below?'],
      friendly: ['Hope your week is going well! Would love to hop on a quick call.', 'Let us catch up for a few minutes to sync on this.'],
      concise: ['Requesting a quick sync on the topic below:', 'Let us schedule a brief call regarding:'],
      formal: ['I would appreciate an opportunity to schedule a formal discussion at your convenience.', 'May I request a brief meeting to review the matters outlined below?'],
      persuasive: ['A quick 15-minute alignment now will save us significant time this week.', 'Let us connect briefly to lock in our plan and accelerate delivery.'],
    },
    'status-update': {
      professional: ['Here is a brief update on our current progress and upcoming milestones.', 'I am sharing the latest status on our ongoing workstream.'],
      friendly: ['Wanted to share a quick progress update with you!', 'Good news—here is where things stand right now:'],
      concise: ['Current project status:', 'Quick status update:'],
      formal: ['Please find below the latest progress summary for your review.', 'I am pleased to submit the current status report on this initiative.'],
      persuasive: ['We are making strong headway—here is what we have achieved so far:', 'Momentum is strong across our deliverables; below is the latest snapshot:'],
    },
    'leave-request': {
      professional: ['I am writing to request leave as outlined below.', 'Please accept this note as my formal leave request.'],
      friendly: ['I wanted to let you know in advance about my upcoming leave request.', 'Writing to request a short break on the dates mentioned below.'],
      concise: ['Requesting leave for the dates below:', 'Leave request summary:'],
      formal: ['I respectfully submit my request for leave during the period specified below.', 'I am writing to seek your approval for planned leave.'],
      persuasive: ['I have ensured full coverage for all active tasks while I am away.', 'Everything is handed over smoothly for the dates below:'],
    },
    proposal: {
      professional: ['I am reaching out to share a tailored solution that aligns with your team’s goals.', 'Thank you for your time—here is a concise overview of how we can help.'],
      friendly: ['Thought you might find this useful for your team!', 'Excited to share an idea that could save your team real time and effort.'],
      concise: ['Here is a brief proposal for your review:', 'Sharing a quick solution overview:'],
      formal: ['Please find enclosed our proposal for your consideration.', 'We are pleased to present the following solution tailored to your requirements.'],
      persuasive: ['Here is how your team can cut costs and move faster starting this week:', 'Organizations adopting this approach see immediate privacy and speed gains:'],
    },
    apology: {
      professional: ['Thank you for your patience. I sincerely apologize for the inconvenience caused.', 'I am writing to address the recent issue and share how we have resolved it.'],
      friendly: ['So sorry for the hiccup on our end—thank you for bearing with us.', 'Apologies for the delay earlier; I wanted to update you right away.'],
      concise: ['Apologies for the inconvenience. Here is the resolution:', 'Sorry for the delay—this has now been resolved:'],
      formal: ['Please accept our sincere apologies for any inconvenience caused by this matter.', 'We regret the disruption experienced and have taken immediate corrective action.'],
      persuasive: ['Your trust matters to us, and we moved immediately to resolve this cleanly.', 'We take full ownership of the issue and have put safeguards in place:'],
    },
    'thank-you': {
      professional: ['Thank you very much for your support and collaboration on this.', 'I wanted to express my sincere appreciation for your contribution.'],
      friendly: ['Just wanted to say a huge thank you!', 'Really appreciate all your help and energy on this!'],
      concise: ['Thank you for your help on this:', 'Quick note of appreciation:'],
      formal: ['I would like to extend my sincere gratitude for your valuable assistance.', 'Please accept my heartfelt thanks for your support and guidance.'],
      persuasive: ['Your partnership made a measurable difference to this outcome.', 'Thank you for driving this forward—together we achieved a strong result.'],
    },
    'invoice-reminder': {
      professional: ['I hope you are well. This is a gentle reminder regarding the pending invoice below.', 'I am writing to check on the payment status for the invoice noted below.'],
      friendly: ['Hope all is well! Just sending a quick, friendly reminder on this invoice.', 'Checking in gently regarding the invoice mentioned below.'],
      concise: ['Friendly reminder regarding pending invoice:', 'Payment status check:'],
      formal: ['We write to respectfully remind you of the outstanding invoice detailed below.', 'Kindly review the payment status of the invoice referenced below at your earliest convenience.'],
      persuasive: ['To keep billing and account records up to date, please review the pending invoice below.', 'Settling this invoice at your earliest convenience ensures uninterrupted service.'],
    },
  };

  const list = openers[purpose][tone];
  return list[seed % list.length];
}

function buildSubjectLines(input: EmailGenerationInput): string[] {
  const topic = extractTopicSnippet(input.context);
  const rec = input.recipient.trim();

  switch (input.purpose) {
    case 'follow-up':
      return [
        `Follow-Up: ${topic}`,
        `Checking In: ${topic}`,
        `Quick Update Needed — ${topic}`,
        `Re: ${topic}`,
        rec ? `${rec} — Next Steps on ${topic}` : `Next Steps: ${topic}`,
      ];
    case 'meeting':
      return [
        `Meeting Request: ${topic}`,
        `Quick Sync? ${topic}`,
        `Invitation: Discussion on ${topic}`,
        `15-Min Call: ${topic}`,
        `Scheduling Alignment — ${topic}`,
      ];
    case 'status-update':
      return [
        `Status Update: ${topic}`,
        `Progress Report — ${topic}`,
        `Weekly Update: ${topic}`,
        `Milestone Update & Next Steps: ${topic}`,
        `Project Snapshot: ${topic}`,
      ];
    case 'leave-request':
      return [
        `Leave Request — ${input.sender.trim() || 'Team Member'}`,
        `Planned Leave Notice: ${topic}`,
        `Request for Time Off — ${topic}`,
        `OOO & Handover Details (${input.sender.trim() || 'Leave Request'})`,
        `Approval Needed: Leave Request`,
      ];
    case 'proposal':
      return [
        `Proposal: ${topic}`,
        `Idea for Your Team — ${topic}`,
        `How We Can Help With ${topic}`,
        `Quick Overview: ${topic}`,
        `Partnership Opportunity: ${topic}`,
      ];
    case 'apology':
      return [
        `Update & Apology: ${topic}`,
        `Issue Resolved — ${topic}`,
        `Sincere Apologies & Fix: ${topic}`,
        `Follow-Up on Recent Issue (${topic})`,
        `Action Taken: ${topic}`,
      ];
    case 'thank-you':
      return [
        `Thank You! ${topic}`,
        `Much Appreciated — ${topic}`,
        `Gratitude for Your Support on ${topic}`,
        `Thank You for the Great Collaboration`,
        `Appreciation Note: ${topic}`,
      ];
    case 'invoice-reminder':
      return [
        `Friendly Reminder: ${topic}`,
        `Payment Status Check — ${topic}`,
        `Invoice Follow-Up: ${topic}`,
        `Gentle Reminder Regarding ${topic}`,
        `Action Needed: Pending Invoice (${topic})`,
      ];
  }
}

export function generateInstantEmail(input: EmailGenerationInput): GeneratedEmailDraft {
  const seed = input.variationSeed ?? 0;
  const greeting = getGreeting(input.tone, input.recipient, seed);
  const opener = getOpeningLine(input.purpose, input.tone, seed);
  const signOff = getSignOff(input.tone, input.sender);

  const rawContext = input.context.trim();
  const rawCta = input.callToAction.trim();

  const subjects = buildSubjectLines(input);
  const paragraphs: string[] = [greeting];

  if (input.length === 'short') {
    const core = rawContext ? `${opener} ${rawContext}` : opener;
    paragraphs.push(core);
    if (rawCta) paragraphs.push(rawCta);
  } else if (input.length === 'medium') {
    paragraphs.push(opener);
    if (rawContext) paragraphs.push(rawContext);
    if (rawCta) paragraphs.push(rawCta);
  } else {
    // detailed
    paragraphs.push(opener);
    if (rawContext) {
      const bulletLines = rawContext
        .split(/[;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (bulletLines.length > 1) {
        paragraphs.push(bulletLines.map((b) => `• ${b}`).join('\n'));
      } else {
        paragraphs.push(`Context & Key Details:\n• ${rawContext}`);
      }
    }
    if (rawCta) {
      paragraphs.push(`Next Steps:\n${rawCta}`);
    }
    if (input.tone === 'formal' || input.tone === 'professional') {
      paragraphs.push('Please feel free to reply if you require any additional information.');
    }
  }

  paragraphs.push(signOff);

  return {
    subjects,
    body: paragraphs.join('\n\n'),
  };
}
