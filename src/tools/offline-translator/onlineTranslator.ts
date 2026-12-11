function splitTextForOnlineApi(text: string, maxChars = 420): Array<{ text: string; newline: boolean }> {
  const lines = text.split(/\n/);
  const chunks: Array<{ text: string; newline: boolean }> = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      chunks.push({ text: '', newline: true });
      continue;
    }

    if (line.length <= maxChars) {
      chunks.push({ text: line, newline: true });
      continue;
    }

    const sentences = line.match(/[^.!?।]+[.!?।]*\s*/g) ?? [line];
    let buf = '';
    for (const s of sentences) {
      if ((buf + s).length > maxChars && buf.trim()) {
        chunks.push({ text: buf.trim(), newline: false });
        buf = s;
      } else {
        buf += s;
      }
    }
    if (buf.trim()) {
      chunks.push({ text: buf.trim(), newline: true });
    }
  }

  return chunks;
}

async function translateChunkMyMemory(
  chunk: string,
  srcIso: string,
  tgtIso: string,
  optionalEmail?: string
): Promise<string> {
  const params = new URLSearchParams({
    q: chunk,
    langpair: `${srcIso}|${tgtIso}`,
  });
  if (optionalEmail?.trim()) {
    params.set('de', optionalEmail.trim());
  }

  const res = await fetch(`https://api.mymemory.translated.net/get?${params.toString()}`);
  if (!res.ok) {
    throw new Error(`MyMemory HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    responseStatus?: number;
    responseDetails?: string;
    responseData?: { translatedText?: string };
  };

  if (data.responseStatus && data.responseStatus !== 200) {
    throw new Error(data.responseDetails || `MyMemory error (${data.responseStatus})`);
  }

  const translated = data.responseData?.translatedText;
  if (typeof translated !== 'string') {
    throw new Error('Unexpected response from MyMemory.');
  }
  return translated;
}

async function translateChunkLingva(
  chunk: string,
  srcIso: string,
  tgtIso: string
): Promise<string> {
  const src = srcIso === 'zh-CN' ? 'zh' : srcIso;
  const tgt = tgtIso === 'zh-CN' ? 'zh' : tgtIso;
  const url = `https://lingva.ml/api/v1/${encodeURIComponent(src)}/${encodeURIComponent(
    tgt
  )}/${encodeURIComponent(chunk)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Lingva HTTP ${res.status}`);
  }
  const data = (await res.json()) as { translation?: string };
  if (typeof data.translation !== 'string') {
    throw new Error('Unexpected response from Lingva.');
  }
  return data.translation;
}

export async function translateOnlineFast(
  text: string,
  srcIso: string,
  tgtIso: string,
  options?: {
    provider?: 'mymemory' | 'lingva';
    email?: string;
    onProgress?: (current: number, total: number) => void;
  }
): Promise<{ text: string; providerUsed: string }> {
  const chunks = splitTextForOnlineApi(text, 420);
  const nonEmptyTotal = chunks.filter((c) => c.text.length > 0).length;
  let done = 0;
  let out = '';
  let providerUsed = options?.provider === 'lingva' ? 'Lingva' : 'MyMemory';

  for (const chunk of chunks) {
    if (!chunk.text) {
      out += '\n';
      continue;
    }

    done++;
    options?.onProgress?.(done, nonEmptyTotal);

    let translated: string;
    if (options?.provider === 'lingva') {
      try {
        translated = await translateChunkLingva(chunk.text, srcIso, tgtIso);
      } catch {
        providerUsed = 'MyMemory (fallback)';
        translated = await translateChunkMyMemory(chunk.text, srcIso, tgtIso, options?.email);
      }
    } else {
      try {
        translated = await translateChunkMyMemory(chunk.text, srcIso, tgtIso, options?.email);
      } catch {
        providerUsed = 'Lingva (fallback)';
        translated = await translateChunkLingva(chunk.text, srcIso, tgtIso);
      }
    }

    out += translated + (chunk.newline ? '\n' : ' ');
  }

  return {
    text: out.trim(),
    providerUsed,
  };
}
