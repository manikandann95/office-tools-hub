export type MermaidTheme = 'dark' | 'default' | 'forest' | 'neutral' | 'base';

export interface MermaidApi {
  initialize: (config: Record<string, unknown>) => void;
  render: (
    id: string,
    text: string
  ) => Promise<{ svg: string; bindFunctions?: (element: Element) => void }>;
  parse?: (text: string, options?: { suppressErrors?: boolean }) => Promise<unknown>;
}

const MERMAID_CDNS = [
  'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs',
  'https://unpkg.com/mermaid@11/dist/mermaid.esm.min.mjs',
];

let cachedMermaid: Promise<MermaidApi> | null = null;
let lastInitializedTheme: MermaidTheme | null = null;

export async function loadMermaid(): Promise<MermaidApi> {
  if (!cachedMermaid) {
    cachedMermaid = (async () => {
      let lastError: unknown = null;
      for (const url of MERMAID_CDNS) {
        try {
          const mod = (await import(/* @vite-ignore */ url)) as { default?: MermaidApi };
          if (mod?.default?.render) {
            return mod.default;
          }
        } catch (err) {
          lastError = err;
        }
      }
      cachedMermaid = null;
      throw lastError instanceof Error
        ? lastError
        : new Error('Could not load Mermaid.js from CDN. Check internet connection.');
    })();
  }
  return cachedMermaid;
}

export async function renderMermaidDiagram(
  code: string,
  theme: MermaidTheme
): Promise<{ svg: string }> {
  const mermaid = await loadMermaid();

  if (lastInitializedTheme !== theme) {
    mermaid.initialize({
      startOnLoad: false,
      theme,
      securityLevel: 'strict',
      fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif',
    });
    lastInitializedTheme = theme;
  }

  const renderId = `mmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const { svg } = await mermaid.render(renderId, code);
  return { svg };
}

/**
 * Converts simple plain-English lines (e.g. "Step 1 -> Step 2 -> Step 3" or one step per line)
 * into clean Mermaid flowchart syntax.
 */
export function convertPlainStepsToMermaid(
  plainInput: string,
  direction: 'TD' | 'LR' = 'TD'
): string {
  const lines = plainInput
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return '';

  const nodeIds = new Map<string, string>();
  let nextIdx = 1;

  const getNodeExpr = (rawLabel: string): string => {
    const clean = rawLabel.replace(/["\[\]{}]/g, '').trim();
    const key = clean.toLowerCase();
    const existing = nodeIds.get(key);
    if (existing) return existing;

    const id = `N${nextIdx++}`;
    nodeIds.set(key, id);

    // Decision diamond if label ends with '?'
    if (clean.endsWith('?')) {
      return `${id}{"${clean}"}`;
    }
    return `${id}["${clean}"]`;
  };

  const edges: string[] = [];
  const hasExplicitArrows = lines.some((l) => /->|-->|=>/.test(l));

  if (hasExplicitArrows) {
    for (const line of lines) {
      const parts = line
        .split(/\s*(?:-->|->|=>)\s*/)
        .map((p) => p.trim())
        .filter(Boolean);

      for (let i = 0; i < parts.length - 1; i++) {
        // Support optional edge label like "Yes: Save"
        const rawTarget = parts[i + 1];
        const labelMatch = rawTarget.match(/^([^:]{1,24}):\s+(.+)$/);
        const fromExpr = getNodeExpr(parts[i]);
        if (labelMatch) {
          const edgeLabel = labelMatch[1].trim();
          const toExpr = getNodeExpr(labelMatch[2]);
          edges.push(`  ${fromExpr} -->|${edgeLabel}| ${toExpr}`);
        } else {
          const toExpr = getNodeExpr(rawTarget);
          edges.push(`  ${fromExpr} --> ${toExpr}`);
        }
      }
    }
  } else {
    for (let i = 0; i < lines.length - 1; i++) {
      const a = getNodeExpr(lines[i].replace(/^[-*\d.)]+\s*/, ''));
      const b = getNodeExpr(lines[i + 1].replace(/^[-*\d.)]+\s*/, ''));
      edges.push(`  ${a} --> ${b}`);
    }
    if (lines.length === 1) {
      edges.push(`  ${getNodeExpr(lines[0])}`);
    }
  }

  return `flowchart ${direction}\n${edges.join('\n')}`;
}

/**
 * Exports an SVG string to a high-resolution PNG Blob via offscreen Canvas.
 */
export async function exportSvgStringToPngBlob(
  svgString: string,
  scale = 2,
  bgColor: string | null = '#0f172a'
): Promise<Blob> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgString, 'image/svg+xml');
  const svgEl = doc.documentElement;

  let width = 800;
  let height = 600;
  const viewBox = svgEl.getAttribute('viewBox');
  if (viewBox) {
    const parts = viewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      width = parts[2];
      height = parts[3];
    }
  } else {
    const wAttr = Number.parseFloat(svgEl.getAttribute('width') ?? '');
    const hAttr = Number.parseFloat(svgEl.getAttribute('height') ?? '');
    if (Number.isFinite(wAttr) && wAttr > 0) width = wAttr;
    if (Number.isFinite(hAttr) && hAttr > 0) height = hAttr;
  }

  svgEl.setAttribute('width', String(Math.ceil(width)));
  svgEl.setAttribute('height', String(Math.ceil(height)));
  const serialized = new XMLSerializer().serializeToString(svgEl);

  const imgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to rasterize SVG into PNG.'));
    el.src = imgUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create canvas context.');

  if (bgColor) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, width, height);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed.'))),
      'image/png'
    );
  });
}
