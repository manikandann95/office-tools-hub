export type QrErrorCorrectionLevel = 'L' | 'M' | 'Q' | 'H';

export interface QrRenderOptions {
  size: number;
  margin: number;
  errorCorrectionLevel: QrErrorCorrectionLevel;
  darkColor: string;
  lightColor: string;
  logoDataUrl?: string | null;
  logoScale?: number; // fraction of QR canvas width, e.g. 0.2
}

export interface UtmParams {
  enabled: boolean;
  source: string;
  medium: string;
  campaign: string;
  content: string;
}

export interface NormalizedUrlResult {
  finalUrl: string;
  displayHost: string;
  isValid: boolean;
  warning: string | null;
}

export interface QrModuleApi {
  toString: (
    text: string,
    options?: {
      type?: 'svg' | 'utf8' | 'terminal';
      width?: number;
      margin?: number;
      errorCorrectionLevel?: QrErrorCorrectionLevel;
      color?: { dark?: string; light?: string };
    }
  ) => Promise<string>;
  toCanvas: (
    canvas: HTMLCanvasElement,
    text: string,
    options?: {
      width?: number;
      margin?: number;
      errorCorrectionLevel?: QrErrorCorrectionLevel;
      color?: { dark?: string; light?: string };
    }
  ) => Promise<void>;
}

const QRCODE_CDNS = [
  'https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm',
  'https://esm.sh/qrcode@1.5.4',
];

let cachedQrModule: Promise<QrModuleApi> | null = null;

export async function loadQrCodeLibrary(): Promise<QrModuleApi> {
  if (!cachedQrModule) {
    cachedQrModule = (async () => {
      let lastError: unknown = null;
      for (const url of QRCODE_CDNS) {
        try {
          const mod = (await import(/* @vite-ignore */ url)) as {
            default?: QrModuleApi;
            toString?: QrModuleApi['toString'];
            toCanvas?: QrModuleApi['toCanvas'];
          };
          const api = mod?.default ?? mod;
          if (api && typeof api.toString === 'function' && typeof api.toCanvas === 'function') {
            return {
              toString: api.toString.bind(api),
              toCanvas: api.toCanvas.bind(api),
            };
          }
        } catch (err) {
          lastError = err;
        }
      }
      cachedQrModule = null;
      throw lastError instanceof Error
        ? lastError
        : new Error('Could not load QRCode library from CDN. Check internet connection.');
    })();
  }
  return cachedQrModule;
}

export function buildTargetWebsiteUrl(rawInput: string, utm: UtmParams): NormalizedUrlResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      finalUrl: '',
      displayHost: '',
      isValid: false,
      warning: 'Enter a website link to generate a QR code.',
    };
  }

  const hasExplicitScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed);
  const candidate = hasExplicitScheme ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        finalUrl: candidate,
        displayHost: parsed.host || trimmed,
        isValid: false,
        warning: 'Only http:// and https:// website links are recommended here.',
      };
    }

    if (utm.enabled) {
      if (utm.source.trim()) parsed.searchParams.set('utm_source', utm.source.trim());
      if (utm.medium.trim()) parsed.searchParams.set('utm_medium', utm.medium.trim());
      if (utm.campaign.trim()) parsed.searchParams.set('utm_campaign', utm.campaign.trim());
      if (utm.content.trim()) parsed.searchParams.set('utm_content', utm.content.trim());
    }

    const host = parsed.hostname;
    const looksLikeDomain = host === 'localhost' || (host.includes('.') && !host.endsWith('.'));
    let warning: string | null = null;
    if (!looksLikeDomain) {
      warning = 'Hostname has no top-level domain (e.g., .com or .in). Double-check before printing.';
    } else if (parsed.protocol === 'http:') {
      warning = 'Using unencrypted http:// — switch to https:// if the site supports SSL.';
    }

    return {
      finalUrl: parsed.toString(),
      displayHost: parsed.host,
      isValid: true,
      warning,
    };
  } catch {
    return {
      finalUrl: trimmed,
      displayHost: trimmed,
      isValid: false,
      warning: 'URL format looks invalid. Check for spaces or unsupported characters.',
    };
  }
}

export function getColorContrastRatio(hexA: string, hexB: string): number {
  const luminance = (hex: string): number => {
    const clean = hex.replace('#', '');
    const full =
      clean.length === 3
        ? clean
            .split('')
            .map((c) => c + c)
            .join('')
        : clean.padEnd(6, '0').slice(0, 6);
    const r = parseInt(full.slice(0, 2), 16) / 255;
    const g = parseInt(full.slice(2, 4), 16) / 255;
    const b = parseInt(full.slice(4, 6), 16) / 255;
    const toLinear = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  };
  const l1 = luminance(hexA);
  const l2 = luminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

function escapeXmlAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function injectLogoIntoSvg(svg: string, logoDataUrl: string, bgColor: string, logoScale: number): string {
  const viewBoxMatch = svg.match(/viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/);
  const vbWidth = viewBoxMatch ? Number(viewBoxMatch[1]) : 100;
  const vbHeight = viewBoxMatch ? Number(viewBoxMatch[2]) : 100;
  const boxSize = Math.min(vbWidth, vbHeight) * logoScale;
  const padding = boxSize * 0.14;
  const plateSize = boxSize + padding * 2;
  const plateX = (vbWidth - plateSize) / 2;
  const plateY = (vbHeight - plateSize) / 2;
  const logoX = (vbWidth - boxSize) / 2;
  const logoY = (vbHeight - boxSize) / 2;
  const radius = plateSize * 0.18;

  const overlay = [
    `<rect x="${plateX.toFixed(2)}" y="${plateY.toFixed(2)}" width="${plateSize.toFixed(2)}" height="${plateSize.toFixed(2)}" rx="${radius.toFixed(2)}" ry="${radius.toFixed(2)}" fill="${escapeXmlAttr(bgColor)}" />`,
    `<image href="${escapeXmlAttr(logoDataUrl)}" x="${logoX.toFixed(2)}" y="${logoY.toFixed(2)}" width="${boxSize.toFixed(2)}" height="${boxSize.toFixed(2)}" preserveAspectRatio="xMidYMid meet" />`,
  ].join('');

  return svg.replace('</svg>', `${overlay}</svg>`);
}

export async function generateQrSvg(text: string, options: QrRenderOptions): Promise<string> {
  const qr = await loadQrCodeLibrary();
  const svg = await qr.toString(text, {
    type: 'svg',
    width: options.size,
    margin: options.margin,
    errorCorrectionLevel: options.errorCorrectionLevel,
    color: {
      dark: options.darkColor,
      light: options.lightColor,
    },
  });

  if (options.logoDataUrl) {
    return injectLogoIntoSvg(svg, options.logoDataUrl, options.lightColor, options.logoScale ?? 0.2);
  }
  return svg;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode center logo image.'));
    img.src = src;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export async function renderQrPngBlob(text: string, options: QrRenderOptions): Promise<Blob> {
  const qr = await loadQrCodeLibrary();
  const canvas = document.createElement('canvas');
  canvas.width = options.size;
  canvas.height = options.size;

  await qr.toCanvas(canvas, text, {
    width: options.size,
    margin: options.margin,
    errorCorrectionLevel: options.errorCorrectionLevel,
    color: {
      dark: options.darkColor,
      light: options.lightColor,
    },
  });

  if (options.logoDataUrl) {
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const img = await loadImage(options.logoDataUrl);
      const scale = options.logoScale ?? 0.2;
      const boxSize = canvas.width * scale;
      const padding = boxSize * 0.14;
      const plateSize = boxSize + padding * 2;
      const plateX = (canvas.width - plateSize) / 2;
      const plateY = (canvas.height - plateSize) / 2;

      ctx.save();
      drawRoundedRectPath(ctx, plateX, plateY, plateSize, plateSize, plateSize * 0.18);
      ctx.fillStyle = options.lightColor;
      ctx.fill();

      // Fit uploaded image proportionally inside the center box
      const aspect = img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1;
      const drawW = aspect >= 1 ? boxSize : boxSize * aspect;
      const drawH = aspect >= 1 ? boxSize / aspect : boxSize;
      const drawX = (canvas.width - drawW) / 2;
      const drawY = (canvas.height - drawH) / 2;
      ctx.drawImage(img, drawX, drawY, drawW, drawH);
      ctx.restore();
    }
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode QR PNG image.'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}
