export interface ToolMeta {
  id: string;
  code: string;
  name: string;
  category: 'Office Tools';
  description: string;
  badge: string;
  ready: boolean;
}

export const OFFICE_TOOLS: ToolMeta[] = [
  {
    id: 'pdf-manipulator',
    code: 'a',
    name: 'PDF Manipulator',
    category: 'Office Tools',
    description:
      'Merge multiple PDFs, view page thumbnails, multi-select & right-click to delete or extract pages, rotate, and drag-to-reorder.',
    badge: 'PDF · Client-Side',
    ready: true,
  },
  {
    id: 'pdf-to-docx',
    code: 'b',
    name: 'Convert PDF to DOCX',
    category: 'Office Tools',
    description:
      'Extract text & structure—or run built-in OCR on scanned PDFs—into editable Word (.docx) files.',
    badge: 'PDF → DOCX + OCR',
    ready: true,
  },
  {
    id: 'pdf-to-image',
    code: 'c',
    name: 'Convert PDF to Image',
    category: 'Office Tools',
    description: 'Render PDF pages to high-DPI PNG, JPG, or WebP images individually or as a ZIP.',
    badge: 'PDF → PNG/JPG',
    ready: true,
  },
  {
    id: 'paraphraser',
    code: 'd',
    name: 'Paraphrasing Tool',
    category: 'Office Tools',
    description: 'Rewrite and refine sentences in 5 tones using instant rules or local in-browser AI.',
    badge: 'Local AI + Instant',
    ready: true,
  },
  {
    id: 'pii-redactor',
    code: 'e',
    name: 'PII Redactor',
    category: 'Office Tools',
    description:
      'Auto-detect PII in PDFs, scanned docs, images & text—plus draw manual redaction highlights and preview before permanent export.',
    badge: 'PDF / Image / OCR',
    ready: true,
  },
  {
    id: 'grammar-checker',
    code: 'f',
    name: 'Grammar Checker (English India)',
    category: 'Office Tools',
    description:
      'Check grammar, punctuation, clarity, and Indian/British English spellings (en-IN) offline in your browser.',
    badge: 'en-IN · Writing',
    ready: true,
  },
  {
    id: 'offline-translator',
    code: 'g',
    name: 'AI Translator (Online + Offline)',
    category: 'Office Tools',
    description:
      'Instant online translation (0 MB, fast) or local offline NLLB-200 AI across Tamil, Kannada, Hindi, Telugu, English & global languages.',
    badge: 'Online + Local AI',
    ready: true,
  },
  {
    id: 'image-converter',
    code: 'h',
    name: 'Image Format Converter',
    category: 'Office Tools',
    description:
      'Convert between PNG, JPG, JPEG, WebP, AVIF, BMP & ICO with live size, quality, and transparency previews.',
    badge: 'PNG/JPG/WebP/ICO',
    ready: true,
  },
  {
    id: 'image-cropper',
    code: 'i',
    name: 'Image Cropper',
    category: 'Office Tools',
    description:
      'Crop with 8-handle drag & exact pixel coordinates, lock aspect ratios (including Passport 35:45), rotate, straighten, flip, or apply circle masks.',
    badge: 'Crop · Rotate · Circle',
    ready: true,
  },
  {
    id: 'text-to-diagram',
    code: 'j',
    name: 'Text to Diagram',
    category: 'Office Tools',
    description:
      'Turn Mermaid syntax or plain-text steps into live flowcharts, sequence diagrams, ERDs, Gantt charts & mindmaps with SVG/PNG export.',
    badge: 'Mermaid · SVG/PNG',
    ready: true,
  },
  {
    id: 'image-to-text',
    code: 'k',
    name: 'Image to Text (OCR)',
    category: 'Office Tools',
    description:
      'Extract text from screenshots, photos, HEIC, or scanned images offline via Tesseract OCR (English, Tamil, Kannada, Hindi, Telugu & more) with Ctrl+V paste.',
    badge: 'OCR · Paste · Batch',
    ready: true,
  },
  {
    id: 'word-counter',
    code: 'l',
    name: 'Words Counter',
    category: 'Office Tools',
    description:
      'Real-time words, characters, reading/speaking time, Flesch readability, goal limits, case tools, and keyword density analyzer.',
    badge: 'Text · Readability',
    ready: true,
  },
  {
    id: 'email-generator',
    code: 'm',
    name: 'AI Email Subject & Content Generator',
    category: 'Office Tools',
    description:
      'Generate 5 subject options and ready-to-send email bodies across 8 office purposes, 5 tones, and 3 lengths—instant 0-MB or optional local AI.',
    badge: 'Instant + Local AI',
    ready: true,
  },
  {
    id: 'calendar-generator',
    code: 'n',
    name: 'Custom Printable Calendar Generator',
    category: 'Office Tools',
    description:
      'Design printable Monthly, Weekly & Full-Year calendars with India/US holidays, custom events, notes column, Ink-Saver theme & A4/Letter PDF export.',
    badge: 'Print · PDF · PNG',
    ready: true,
  },
  {
    id: 'qr-generator',
    code: 'o',
    name: 'QR Code Generator',
    category: 'Office Tools',
    description:
      'Generate custom website link QR codes with UTM campaign parameters, color themes, center logo badge, error correction control & SVG/PNG export.',
    badge: 'SVG · PNG · Logo',
    ready: true,
  },
  {
    id: 'image-to-pdf',
    code: 'p',
    name: 'Image(s) to PDF',
    category: 'Office Tools',
    description:
      'Combine PNG, JPG, JPEG, WebP, AVIF, BMP, ICO, HEIC/HEIF images or image-only ZIP archives into a PDF 100% locally in your browser with live page & PDF preview.',
    badge: 'Images/ZIP → PDF',
    ready: true,
  },
  {
    id: 'pdf-editor',
    code: 'q',
    name: 'PDF Editor & Annotator',
    category: 'Office Tools',
    description:
      'Read, fill normal or scanned PDF forms, insert text, images & signatures, highlight, draw ink, or whiteout 100% locally with IndexedDB auto-save.',
    badge: 'Text · Sign · Highlight',
    ready: true,
  },
];
