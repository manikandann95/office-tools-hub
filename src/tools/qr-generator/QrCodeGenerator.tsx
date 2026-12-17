import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  Link2,
  Loader2,
  QrCode,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { triggerBlobDownload } from '../../lib/pdfWorker';
import {
  buildTargetWebsiteUrl,
  generateQrSvg,
  getColorContrastRatio,
  QrErrorCorrectionLevel,
  renderQrPngBlob,
  UtmParams,
} from './qrLoader';

interface ColorPreset {
  label: string;
  dark: string;
  light: string;
}

const COLOR_PRESETS: ColorPreset[] = [
  { label: 'Classic Black', dark: '#0f172a', light: '#ffffff' },
  { label: 'Indigo Brand', dark: '#312e81', light: '#ffffff' },
  { label: 'Ocean Blue', dark: '#0369a1', light: '#f8fafc' },
  { label: 'Emerald Leaf', dark: '#065f46', light: '#ffffff' },
  { label: 'Royal Violet', dark: '#581c87', light: '#faf5ff' },
  { label: 'Midnight Dark', dark: '#f8fafc', light: '#0f172a' },
];

const QUICK_LINKS = [
  { label: 'GitHub', url: 'https://github.com' },
  { label: 'Portfolio', url: 'https://example.com/portfolio' },
  { label: 'Feedback Form', url: 'https://forms.gle/example-survey' },
  { label: 'Product Docs', url: 'https://docs.example.com/getting-started' },
];

const ECC_OPTIONS: { level: QrErrorCorrectionLevel; label: string; hint: string }[] = [
  { level: 'L', label: 'L (7%)', hint: 'Smallest pattern' },
  { level: 'M', label: 'M (15%)', hint: 'Balanced default' },
  { level: 'Q', label: 'Q (25%)', hint: 'Durable print' },
  { level: 'H', label: 'H (30%)', hint: 'Best for logos' },
];

const SIZE_OPTIONS = [256, 512, 1024, 2048];

function makeLinkBadgeSvgDataUrl(accentColor: string, bgColor: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect width="64" height="64" rx="14" fill="${accentColor}"/>
    <path d="M26 38l12-12M23 29l-3 3a8.5 8.5 0 0012 12l3-3M41 35l3-3a8.5 8.5 0 00-12-12l-3 3" fill="none" stroke="${bgColor}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function buildSafeFilename(host: string, ext: 'png' | 'svg'): string {
  const slug = (host || 'website-qr')
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/[^a-z0-9.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `qr-${slug || 'website-link'}.${ext}`;
}

export function QrCodeGenerator() {
  const [rawUrl, setRawUrl] = useState('https://github.com');
  const [utm, setUtm] = useState<UtmParams>({
    enabled: false,
    source: 'qr_code',
    medium: 'print',
    campaign: '',
    content: '',
  });

  const [darkColor, setDarkColor] = useState('#0f172a');
  const [lightColor, setLightColor] = useState('#ffffff');
  const [ecc, setEcc] = useState<QrErrorCorrectionLevel>('M');
  const [margin, setMargin] = useState(2);
  const [exportSize, setExportSize] = useState(1024);

  const [logoMode, setLogoMode] = useState<'none' | 'badge' | 'custom'>('none');
  const [customLogoDataUrl, setCustomLogoDataUrl] = useState<string | null>(null);
  const [logoScale, setLogoScale] = useState(0.2);

  const [svgMarkup, setSvgMarkup] = useState<string>('');
  const [isLoadingQr, setIsLoadingQr] = useState(true);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedType, setCopiedType] = useState<'svg' | 'png' | 'url' | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const normalized = useMemo(() => buildTargetWebsiteUrl(rawUrl, utm), [rawUrl, utm]);

  const activeLogoDataUrl = useMemo(() => {
    if (logoMode === 'badge') {
      return makeLinkBadgeSvgDataUrl(darkColor, lightColor);
    }
    if (logoMode === 'custom' && customLogoDataUrl) {
      return customLogoDataUrl;
    }
    return null;
  }, [logoMode, customLogoDataUrl, darkColor, lightColor]);

  const effectiveEcc: QrErrorCorrectionLevel = activeLogoDataUrl && (ecc === 'L' || ecc === 'M') ? 'H' : ecc;
  const contrastRatio = useMemo(() => getColorContrastRatio(darkColor, lightColor), [darkColor, lightColor]);
  const lowContrast = contrastRatio < 3.0;

  useEffect(() => {
    let cancelled = false;
    if (!normalized.finalUrl) {
      setSvgMarkup('');
      setRenderError(null);
      setIsLoadingQr(false);
      return;
    }

    setIsLoadingQr(true);
    setRenderError(null);

    const timer = window.setTimeout(() => {
      generateQrSvg(normalized.finalUrl, {
        size: 320,
        margin,
        errorCorrectionLevel: effectiveEcc,
        darkColor,
        lightColor,
        logoDataUrl: activeLogoDataUrl,
        logoScale,
      })
        .then((svg) => {
          if (cancelled) return;
          setSvgMarkup(svg);
          setIsLoadingQr(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setRenderError(err instanceof Error ? err.message : 'Failed to render QR code.');
          setIsLoadingQr(false);
        });
    }, 90);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [normalized.finalUrl, margin, effectiveEcc, darkColor, lightColor, activeLogoDataUrl, logoScale]);

  const flashCopied = (kind: 'svg' | 'png' | 'url', msg: string) => {
    setCopiedType(kind);
    setStatusMessage(msg);
    window.setTimeout(() => {
      setCopiedType((prev) => (prev === kind ? null : prev));
    }, 2000);
  };

  const handlePasteUrl = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        setRawUrl(text.trim());
        setStatusMessage('Pasted website URL from clipboard.');
      }
    } catch {
      setStatusMessage('Clipboard read permission blocked — paste manually with Ctrl+V.');
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCustomLogoDataUrl(reader.result);
        setLogoMode('custom');
        setEcc('H');
        setStatusMessage(`Added center logo "${file.name}" (Error Correction set to High for reliable scanning).`);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleDownloadSvg = async () => {
    if (!normalized.finalUrl) return;
    try {
      const svg = await generateQrSvg(normalized.finalUrl, {
        size: exportSize,
        margin,
        errorCorrectionLevel: effectiveEcc,
        darkColor,
        lightColor,
        logoDataUrl: activeLogoDataUrl,
        logoScale,
      });
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      triggerBlobDownload(blob, buildSafeFilename(normalized.displayHost, 'svg'));
      setStatusMessage('Downloaded crisp vector SVG.');
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : 'SVG export failed.');
    }
  };

  const handleDownloadPng = async () => {
    if (!normalized.finalUrl) return;
    try {
      const blob = await renderQrPngBlob(normalized.finalUrl, {
        size: exportSize,
        margin,
        errorCorrectionLevel: effectiveEcc,
        darkColor,
        lightColor,
        logoDataUrl: activeLogoDataUrl,
        logoScale,
      });
      triggerBlobDownload(blob, buildSafeFilename(normalized.displayHost, 'png'));
      setStatusMessage(`Downloaded ${exportSize}x${exportSize}px PNG.`);
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : 'PNG export failed.');
    }
  };

  const handleCopySvg = async () => {
    if (!normalized.finalUrl) return;
    try {
      const svg = await generateQrSvg(normalized.finalUrl, {
        size: exportSize,
        margin,
        errorCorrectionLevel: effectiveEcc,
        darkColor,
        lightColor,
        logoDataUrl: activeLogoDataUrl,
        logoScale,
      });
      await navigator.clipboard.writeText(svg);
      flashCopied('svg', 'Copied SVG markup to clipboard.');
    } catch {
      setRenderError('Could not copy SVG to clipboard.');
    }
  };

  const handleCopyPng = async () => {
    if (!normalized.finalUrl) return;
    try {
      const blob = await renderQrPngBlob(normalized.finalUrl, {
        size: exportSize,
        margin,
        errorCorrectionLevel: effectiveEcc,
        darkColor,
        lightColor,
        logoDataUrl: activeLogoDataUrl,
        logoScale,
      });
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
        setRenderError('PNG clipboard copy is not supported in this browser — use Download PNG.');
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      flashCopied('png', `Copied ${exportSize}x${exportSize}px PNG image to clipboard.`);
    } catch {
      setRenderError('Clipboard image copy blocked by browser — use Download PNG instead.');
    }
  };

  const handleCopyFinalUrl = async () => {
    if (!normalized.finalUrl) return;
    try {
      await navigator.clipboard.writeText(normalized.finalUrl);
      flashCopied('url', 'Copied resolved URL to clipboard.');
    } catch {
      setRenderError('Could not copy URL.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left column: URL + customization */}
        <div className="space-y-5 lg:col-span-7">
          {/* Website URL Card */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="qr-url-input" className="flex items-center gap-2 text-sm font-semibold text-white">
                <Link2 className="h-4 w-4 text-indigo-400" />
                Website Link (URL)
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePasteUrl}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
                >
                  <ClipboardPaste className="h-3.5 w-3.5 text-indigo-300" />
                  Paste
                </button>
                {rawUrl && (
                  <button
                    type="button"
                    onClick={() => setRawUrl('')}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-700 transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear
                  </button>
                )}
              </div>
            </div>

            <input
              id="qr-url-input"
              type="url"
              value={rawUrl}
              onChange={(e) => setRawUrl(e.target.value)}
              placeholder="https://your-website.com/landing-page"
              className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />

            {/* Validation + Quick Examples */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              {normalized.finalUrl ? (
                normalized.warning ? (
                  <span className="inline-flex items-center gap-1.5 text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    {normalized.warning}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    Valid website link · {normalized.finalUrl.length} chars
                  </span>
                )
              ) : (
                <span className="text-slate-400">Tip: You can paste links with or without https://</span>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_LINKS.map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => setRawUrl(sample.url)}
                    className="rounded-md border border-slate-800 bg-slate-950/70 px-2 py-0.5 text-[11px] text-slate-300 hover:border-indigo-500/50 hover:text-indigo-200 transition"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>

            {/* UTM Campaign Builder */}
            <div className="border-t border-slate-800 pt-3">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setUtm((prev) => ({ ...prev, enabled: !prev.enabled }))}
                  className="inline-flex items-center gap-2 text-xs font-medium text-indigo-300 hover:text-indigo-200 transition"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {utm.enabled ? 'Hide UTM Tracking Parameters' : 'Add UTM Tracking Parameters (Optional)'}
                </button>
                {utm.enabled && (
                  <span className="text-[11px] text-slate-400">Appends ?utm_... to track scans</span>
                )}
              </div>

              {utm.enabled && (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">utm_source</label>
                    <input
                      type="text"
                      value={utm.source}
                      onChange={(e) => setUtm((prev) => ({ ...prev, source: e.target.value }))}
                      placeholder="qr_code"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">utm_medium</label>
                    <input
                      type="text"
                      value={utm.medium}
                      onChange={(e) => setUtm((prev) => ({ ...prev, medium: e.target.value }))}
                      placeholder="flyer / poster / card"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">utm_campaign</label>
                    <input
                      type="text"
                      value={utm.campaign}
                      onChange={(e) => setUtm((prev) => ({ ...prev, campaign: e.target.value }))}
                      placeholder="launch_2026"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">utm_content</label>
                    <input
                      type="text"
                      value={utm.content}
                      onChange={(e) => setUtm((prev) => ({ ...prev, content: e.target.value }))}
                      placeholder="header_cta"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Colors, Error Correction & Center Logo Card */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                <SlidersHorizontal className="h-4 w-4 text-indigo-400" />
                Style, Reliability &amp; Export Size
              </h3>
              <button
                type="button"
                onClick={() => {
                  setDarkColor(lightColor);
                  setLightColor(darkColor);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                Swap Colors
              </button>
            </div>

            {/* Color Presets */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-400">Quick Color Themes</div>
              <div className="flex flex-wrap gap-2">
                {COLOR_PRESETS.map((preset) => {
                  const active =
                    darkColor.toLowerCase() === preset.dark.toLowerCase() &&
                    lightColor.toLowerCase() === preset.light.toLowerCase();
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setDarkColor(preset.dark);
                        setLightColor(preset.light);
                      }}
                      className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                        active
                          ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                          : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <span
                        className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-sm border border-slate-600"
                        style={{ backgroundColor: preset.light }}
                      >
                        <span className="h-2 w-2 rounded-[2px]" style={{ backgroundColor: preset.dark }} />
                      </span>
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Color Pickers */}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5">
                <div>
                  <div className="text-xs font-medium text-slate-200">QR Foreground</div>
                  <div className="text-[11px] font-mono text-slate-400">{darkColor.toUpperCase()}</div>
                </div>
                <input
                  type="color"
                  value={darkColor}
                  onChange={(e) => setDarkColor(e.target.value)}
                  className="h-8 w-10 cursor-pointer rounded border border-slate-700 bg-transparent"
                />
              </label>

              <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5">
                <div>
                  <div className="text-xs font-medium text-slate-200">Background</div>
                  <div className="text-[11px] font-mono text-slate-400">{lightColor.toUpperCase()}</div>
                </div>
                <input
                  type="color"
                  value={lightColor}
                  onChange={(e) => setLightColor(e.target.value)}
                  className="h-8 w-10 cursor-pointer rounded border border-slate-700 bg-transparent"
                />
              </label>
            </div>

            {lowContrast && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
                Low contrast ratio ({contrastRatio.toFixed(1)}:1). Phone cameras scan best with strong contrast (&ge; 4.5:1).
              </div>
            )}

            {/* Error Correction & Size/Margin */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-300">Error Correction</span>
                  {activeLogoDataUrl && effectiveEcc === 'H' && (
                    <span className="text-[11px] text-emerald-400">Auto-H for logo</span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {ECC_OPTIONS.map((item) => {
                    const selected = effectiveEcc === item.level;
                    return (
                      <button
                        key={item.level}
                        type="button"
                        onClick={() => setEcc(item.level)}
                        className={`rounded-lg border px-2.5 py-1.5 text-left transition ${
                          selected
                            ? 'border-indigo-500 bg-indigo-500/15 text-white'
                            : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                        }`}
                      >
                        <div className="text-xs font-semibold">{item.label}</div>
                        <div className="text-[10px] opacity-80">{item.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-300">Quiet Zone Margin</span>
                    <span className="font-mono text-indigo-300">{margin} modules</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={6}
                    step={1}
                    value={margin}
                    onChange={(e) => setMargin(Number(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>

                <div>
                  <div className="mb-1.5 text-xs font-medium text-slate-300">PNG Resolution</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {SIZE_OPTIONS.map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setExportSize(sz)}
                        className={`rounded-lg border py-1.5 text-xs font-medium transition ${
                          exportSize === sz
                            ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                            : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        {sz}px
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Center Logo Overlay */}
            <div className="border-t border-slate-800 pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-medium text-slate-300">Center Logo / Badge (Optional)</div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setLogoMode('none')}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      logoMode === 'none'
                        ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                        : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    None
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLogoMode('badge');
                      setEcc('H');
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      logoMode === 'badge'
                        ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                        : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    Link Icon
                  </button>
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      logoMode === 'custom'
                        ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                        : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    Upload Logo
                  </button>
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                </div>
              </div>

              {logoMode !== 'none' && (
                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="text-slate-400">Center Logo Size</span>
                    <span className="font-mono text-indigo-300">{Math.round(logoScale * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.14}
                    max={0.25}
                    step={0.01}
                    value={logoScale}
                    onChange={(e) => setLogoScale(Number(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right column: Live QR preview + Export */}
        <div className="lg:col-span-5">
          <div className="sticky top-6 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                <QrCode className="h-4 w-4 text-indigo-400" />
                Live QR Preview
              </h3>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                <ShieldCheck className="h-3 w-3" />
                ECC {effectiveEcc}
              </span>
            </div>

            <div className="flex min-h-[290px] items-center justify-center rounded-2xl border border-slate-800 bg-slate-950/90 p-5">
              {!normalized.finalUrl ? (
                <div className="text-center text-sm text-slate-500 space-y-2">
                  <QrCode className="mx-auto h-10 w-10 opacity-40" />
                  <p>Enter a website link on the left to preview your QR code.</p>
                </div>
              ) : isLoadingQr && !svgMarkup ? (
                <div className="flex flex-col items-center gap-2 text-xs text-slate-400">
                  <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
                  Generating QR code...
                </div>
              ) : renderError ? (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-center text-xs text-rose-200">
                  {renderError}
                </div>
              ) : (
                <div
                  className="w-full max-w-[270px] overflow-hidden rounded-xl shadow-lg [&>svg]:h-auto [&>svg]:w-full [&>svg]:block"
                  dangerouslySetInnerHTML={{ __html: svgMarkup }}
                />
              )}
            </div>

            {/* Resolved Target Link */}
            {normalized.finalUrl && (
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Encoded Destination URL</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyFinalUrl}
                      className="inline-flex items-center gap-1 text-indigo-300 hover:text-indigo-200 transition"
                    >
                      {copiedType === 'url' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      Copy URL
                    </button>
                    {normalized.isValid && (
                      <a
                        href={normalized.finalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200 transition"
                      >
                        Test
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
                <p className="break-all font-mono text-xs text-slate-200">{normalized.finalUrl}</p>
              </div>
            )}

            {/* Download & Copy Buttons */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!normalized.finalUrl || Boolean(renderError)}
                onClick={handleDownloadPng}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-45 transition"
              >
                <Download className="h-4 w-4" />
                Download PNG
              </button>

              <button
                type="button"
                disabled={!normalized.finalUrl || Boolean(renderError)}
                onClick={handleDownloadSvg}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-45 transition"
              >
                <Download className="h-4 w-4" />
                Download SVG
              </button>

              <button
                type="button"
                disabled={!normalized.finalUrl || Boolean(renderError)}
                onClick={handleCopyPng}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-700 hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-45 transition"
              >
                {copiedType === 'png' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedType === 'png' ? 'Copied PNG' : 'Copy PNG'}
              </button>

              <button
                type="button"
                disabled={!normalized.finalUrl || Boolean(renderError)}
                onClick={handleCopySvg}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-700 hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-45 transition"
              >
                {copiedType === 'svg' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedType === 'svg' ? 'Copied SVG' : 'Copy SVG'}
              </button>
            </div>

            {statusMessage && (
              <p className="text-center text-xs text-slate-400">{statusMessage}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
