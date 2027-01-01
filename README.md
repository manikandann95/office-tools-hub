# OfficeTools Hub

A 100% client-side, privacy-first Office Tools web app built with React, TypeScript, Vite, and Tailwind CSS — ready for **GitHub Pages**.

## Implemented Tools
- **a) PDF Manipulator**
  - Merge one or multiple PDFs into a single document
  - Visual page preview grid with high-res inspection modal
  - Multi-select (Click, `Shift+Click` range, page-range input `1-3, 5`, Select All / Invert)
  - Right-click context menu on any page preview to **Extract**, **Delete**, **Duplicate**, **Rotate**, or **Inspect**
  - Drag-and-drop & step-button page reordering + Undo history
- **b) Convert PDF to DOCX**
  - **Editable Text & Structure** mode: detects headings, bullets, bold/italic styles, and paragraphs with per-page inline text editing before export
  - **OCR Text Extraction (Scanned PDFs)** mode: built-in `tesseract.js` client-side OCR (12 languages) with live progress, confidence scores, inline editing, and editable `.docx` export
  - **Exact Visual Pages** mode: embeds each rendered PDF page cleanly into a `.docx` file for layout-heavy PDFs
  - Custom page-range selection & optional Word page breaks
- **c) Convert PDF to Image**
  - Render PDF pages to **PNG**, **JPG**, or **WebP** at `1×` to `3×` DPI scale (with quality slider & optional transparent PNG background)
  - Multi-select pages (`Shift+Click`, page ranges `1-3, 5`)
  - Download individual pages in 1 click or export all selected pages as a single `.zip` archive
- **d) Paraphrasing Tool**
  - 5 tone modes (`Standard`, `Formal`, `Concise`, `Fluency`, `Creative`)
  - **Instant Local Engine** (0 MB, phrase + synonym variation with protected keep-words) & **Browser AI Engine** (`HuggingFaceTB/SmolLM2-360M-Instruct` via WebGPU/WASM in a Web Worker)
  - Word-level diff highlighter, variation generator, and input/output swap
- **e) PII Redactor**
  - Works with **Digital PDFs**, **Scanned PDFs (OCR)**, **Images (PNG/JPG/WebP)**, and **Plain Text**
  - Auto-detects emails, phones, credit cards (Luhn), SSNs, Aadhaar, PAN, IPv4, secrets, and custom keywords
  - Click-and-drag directly on the preview to manually highlight any missed sensitive areas
  - Confirmation preview before permanently flattening/pixelating redactions on export
- **f) Grammar Checker (English India · en-IN)**
  - Indian/British English spelling support (`colour`, `organisation`, `cancelled`, plus valid Indian vocabulary like `lakhs`, `crores`, `prepone`, `Aadhaar`)
  - Detects `en-IN` redundancies & usage patterns (`revert back`, `discuss about`, `cope up with`, `Myself [Name]`, `didn't + past tense`, `a/an` articles, punctuation)
  - Live inline underlines, 1-click **Fix All**, custom dictionary, and optional local AI polish
- **g) AI Translator (Online + Offline)**
  - **Instant Online mode** (default, 0 MB download, zero lag) using CORS-enabled MyMemory & Lingva APIs with automatic fallback
  - **Offline AI mode** (`Xenova/nllb-200-distilled-600M`, `q4`, capped WASM threads + Stop & Free RAM button) cached locally in browser
  - Supports **English, Tamil, Kannada, Hindi, Telugu, Malayalam, Bengali, Marathi, Gujarati, Punjabi, Urdu** + global languages in any direction
- **h) Image Format Converter**
  - Accepts **HEIC/HEIF** (Apple iPhone photos via lazy-loaded `heic-to`), PNG, JPG, JPEG, WebP, AVIF, BMP, GIF, and SVG; converts to **PNG, JPG, JPEG, WebP, AVIF, BMP, or ICO**
  - Live real-time output file size comparison (`%` smaller/larger), compression quality slider, alpha-transparency impact warning + background fill color picker, resize scale, side-by-side checkerboard preview, and multi-image ZIP batch export
- **i) Image Cropper**
  - 8-handle interactive drag/resize crop box with Rule of Thirds grid & exact `X/Y/W/H` pixel inputs
  - Aspect ratio presets (`Free`, `1:1`, `4:3`, `16:9`, `3:2`, `9:16`, `Passport 35:45`) + `Circle` / rounded-corner avatar mask
  - Rotate 90°, fine straighten (`-30°..+30°`), flip H/V, live cropped preview, and PNG/JPG/WebP export
- **j) Text to Diagram**
  - Client-side **Mermaid.js v11** (loaded via dynamic ESM CDN, zero bundle bloat) with live rendering and graceful syntax error messages
  - 8 templates (Flowchart, Sequence, ER Diagram, Class, State, Gantt, Pie, Mindmap) + **Plain Steps → Flowchart** generator
  - Themes, canvas surface toggle (`dark` / `light` / `transparent`), pan & zoom, fullscreen, Copy SVG, and `.svg` / `.png` HD export
- **k) Image to Text (OCR)**
  - Drag & drop, file picker, or **Ctrl+V clipboard screenshot paste** across PNG, JPG, WebP, and HEIC/HEIF
  - Multi-image batch OCR across English, Tamil, Kannada, Hindi, Telugu & bilingual packs with contrast enhancement and brand-safe English autocorrect
  - Interactive text editor, revert chips, Copy, and `.txt` export
- **l) Words Counter**
  - Real-time Words, Characters (with/without spaces), Sentences, Paragraphs, Lines, and Unique Words
  - Reading & Speaking time, Flesch Reading Ease score, target word/character limit presets, case transformers, and 1/2/3-word Keyword Density analyzer
- **m) AI Email Subject & Content Generator**
  - 8 office categories (Follow-Up, Meeting Request, Status Update, Leave Request, Proposal, Apology, Thank You, Invoice Reminder)
  - 5 tones (`Professional`, `Friendly`, `Concise`, `Formal`, `Persuasive`), 3 lengths, 5 selectable subject lines, `mailto:` quick launch, and Instant (0 MB) or optional `SmolLM2` AI drafting
- **n) Custom Printable Calendar Generator**
  - Monthly Planner (with Notes & Goals column + Week Numbers), Weekly Schedule, and Full-Year 12-Month Grid
  - India & US holiday presets, click-to-add color-coded custom events, 5 themes (including Ink-Saver B&W), A4/Letter Landscape & Portrait
  - Native clean browser Print (`@media print`), high-DPI PDF export (`pdf-lib`), and PNG download
- **o) QR Code Generator**
  - Website URL validator/normalizer with optional UTM campaign parameter builder (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`)
  - Custom foreground/background colors with contrast checker, `L`/`M`/`Q`/`H` error correction, quiet-zone margin slider, and optional center logo badge
  - Crisp vector `.svg` and high-resolution `.png` (`256px`–`2048px`) download & clipboard copy
- **p) Image(s) to PDF**
  - Convert PNG, JPG, JPEG, WebP, AVIF, BMP, ICO, HEIC/HEIF images or an image-only `.zip` archive into PDF 100% locally in the browser
  - Drag-to-reorder, rotate 90°, paper sizes (`A4`, `Letter`, `Legal`, `Fit`), margins, `Contain`/`Cover` fit, page numbers, compression presets, live page preview & compiled PDF preview
- **q) PDF Editor & Annotator**
  - Open normal or scanned PDFs 100% in-browser with thumbnail sidebar, zoom, Undo/Redo, and automatic local persistence in IndexedDB (including saved signatures)
  - Add & format text (with optional White Form Mask), upload images or draw signatures, highlight text, draw freehand ink, box/whiteout, and preview compiled output before PDF download

## Local Development
```bash
npm install
npm run dev
```

## Deploy to GitHub Pages
1. Push this directory to a GitHub repository (`main` branch).
2. In your repository on GitHub, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **GitHub Actions**.
4. The included `.github/workflows/deploy.yml` workflow automatically builds `./dist` and publishes it to GitHub Pages.
