import { PDFDocument } from 'pdf-lib';
import { triggerBlobDownload } from '../../lib/pdfWorker';

export type CalendarLayout = 'monthly' | 'yearly' | 'weekly';
export type PaperSize = 'a4' | 'letter';
export type PaperOrientation = 'landscape' | 'portrait';
export type CalendarThemeId = 'indigo' | 'emerald' | 'rose' | 'amber' | 'minimal';
export type HolidayPreset = 'none' | 'india' | 'us';

export interface CalendarEventItem {
  id: string;
  dateKey: string; // YYYY-MM-DD
  title: string;
  color: 'indigo' | 'emerald' | 'rose' | 'amber';
}

export interface CalendarConfig {
  layout: CalendarLayout;
  year: number;
  month: number; // 0..11
  weekAnchorDate: string; // YYYY-MM-DD for weekly mode
  weekStartsOn: 0 | 1; // 0 = Sunday, 1 = Monday
  paperSize: PaperSize;
  orientation: PaperOrientation;
  theme: CalendarThemeId;
  customTitle: string;
  showWeekNumbers: boolean;
  highlightWeekends: boolean;
  includeNotes: boolean;
  holidayPreset: HolidayPreset;
  events: CalendarEventItem[];
}

export interface CalendarThemePalette {
  id: CalendarThemeId;
  label: string;
  headerBg: string;
  headerText: string;
  accentHex: string;
  weekendBg: string;
  borderHex: string;
}

export const CALENDAR_THEMES: Record<CalendarThemeId, CalendarThemePalette> = {
  indigo: {
    id: 'indigo',
    label: 'Classic Indigo',
    headerBg: '#3730a3',
    headerText: '#ffffff',
    accentHex: '#4f46e5',
    weekendBg: '#f1f5f9',
    borderHex: '#cbd5e1',
  },
  emerald: {
    id: 'emerald',
    label: 'Forest Emerald',
    headerBg: '#065f46',
    headerText: '#ffffff',
    accentHex: '#059669',
    weekendBg: '#f0fdf4',
    borderHex: '#cbd5e1',
  },
  rose: {
    id: 'rose',
    label: 'Crimson Rose',
    headerBg: '#9f1239',
    headerText: '#ffffff',
    accentHex: '#e11d48',
    weekendBg: '#fff1f2',
    borderHex: '#cbd5e1',
  },
  amber: {
    id: 'amber',
    label: 'Warm Amber',
    headerBg: '#92400e',
    headerText: '#ffffff',
    accentHex: '#d97706',
    weekendBg: '#fffbeb',
    borderHex: '#cbd5e1',
  },
  minimal: {
    id: 'minimal',
    label: 'Minimal B&W (Ink-Saver)',
    headerBg: '#ffffff',
    headerText: '#0f172a',
    accentHex: '#0f172a',
    weekendBg: '#f8fafc',
    borderHex: '#94a3b8',
  },
};

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const WEEKDAY_NAMES_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function toDateKey(year: number, month: number, day: number): string {
  const mm = String(month + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

export function getIsoWeekNumber(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

export function getWeekdayOrder(weekStartsOn: 0 | 1): number[] {
  return weekStartsOn === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6];
}

export interface MonthCell {
  date: Date;
  dateKey: string;
  day: number;
  inCurrentMonth: boolean;
  isWeekend: boolean;
}

export function buildMonthGrid(
  year: number,
  month: number,
  weekStartsOn: 0 | 1
): MonthCell[][] {
  const firstOfMonth = new Date(year, month, 1);
  const startDow = firstOfMonth.getDay();
  const offset = (startDow - weekStartsOn + 7) % 7;

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalCellsNeeded = offset + daysInMonth;
  const rowsCount = totalCellsNeeded > 35 ? 6 : 5;

  const rows: MonthCell[][] = [];
  let dayCursor = 1 - offset;

  for (let r = 0; r < rowsCount; r++) {
    const row: MonthCell[] = [];
    for (let c = 0; c < 7; c++) {
      const d = new Date(year, month, dayCursor);
      const dow = d.getDay();
      row.push({
        date: d,
        dateKey: toDateKey(d.getFullYear(), d.getMonth(), d.getDate()),
        day: d.getDate(),
        inCurrentMonth: d.getMonth() === month,
        isWeekend: dow === 0 || dow === 6,
      });
      dayCursor++;
    }
    rows.push(row);
  }
  return rows;
}

export function buildWeekDates(anchorDateStr: string, weekStartsOn: 0 | 1): MonthCell[] {
  const parsed = anchorDateStr ? new Date(`${anchorDateStr}T00:00:00`) : new Date();
  const base = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const offset = (base.getDay() - weekStartsOn + 7) % 7;
  const start = new Date(base.getFullYear(), base.getMonth(), base.getDate() - offset);

  const cells: MonthCell[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const dow = d.getDay();
    cells.push({
      date: d,
      dateKey: toDateKey(d.getFullYear(), d.getMonth(), d.getDate()),
      day: d.getDate(),
      inCurrentMonth: true,
      isWeekend: dow === 0 || dow === 6,
    });
  }
  return cells;
}

function getNthWeekdayOfMonth(
  year: number,
  month: number,
  weekday: number,
  nth: number
): string {
  const firstDow = new Date(year, month, 1).getDay();
  const day = 1 + ((weekday - firstDow + 7) % 7) + (nth - 1) * 7;
  return toDateKey(year, month, day);
}

function getLastWeekdayOfMonth(year: number, month: number, weekday: number): string {
  const lastDate = new Date(year, month + 1, 0);
  const diff = (lastDate.getDay() - weekday + 7) % 7;
  return toDateKey(year, month, lastDate.getDate() - diff);
}

export function getPresetHolidays(year: number, preset: HolidayPreset): Map<string, string> {
  const map = new Map<string, string>();
  if (preset === 'none') return map;

  if (preset === 'india') {
    map.set(toDateKey(year, 0, 1), "New Year's Day");
    map.set(toDateKey(year, 0, 26), 'Republic Day');
    map.set(toDateKey(year, 4, 1), 'May Day');
    map.set(toDateKey(year, 7, 15), 'Independence Day');
    map.set(toDateKey(year, 9, 2), 'Gandhi Jayanti');
    map.set(toDateKey(year, 11, 25), 'Christmas');
  } else if (preset === 'us') {
    map.set(toDateKey(year, 0, 1), "New Year's Day");
    map.set(getNthWeekdayOfMonth(year, 0, 1, 3), 'MLK Jr. Day');
    map.set(getNthWeekdayOfMonth(year, 1, 1, 3), "Presidents' Day");
    map.set(getLastWeekdayOfMonth(year, 4, 1), 'Memorial Day');
    map.set(toDateKey(year, 5, 19), 'Juneteenth');
    map.set(toDateKey(year, 6, 4), 'Independence Day');
    map.set(getNthWeekdayOfMonth(year, 8, 1, 1), 'Labor Day');
    map.set(toDateKey(year, 10, 11), 'Veterans Day');
    map.set(getNthWeekdayOfMonth(year, 10, 4, 4), 'Thanksgiving');
    map.set(toDateKey(year, 11, 25), 'Christmas Day');
  }

  return map;
}

const EVENT_COLOR_HEX: Record<CalendarEventItem['color'], { bg: string; text: string }> = {
  indigo: { bg: '#e0e7ff', text: '#3730a3' },
  emerald: { bg: '#d1fae5', text: '#065f46' },
  rose: { bg: '#ffe4e6', text: '#9f1239' },
  amber: { bg: '#fef3c7', text: '#92400e' },
};

// Paper dimensions in PDF points (72 pt = 1 inch)
function getPaperDimensionsPt(
  paperSize: PaperSize,
  orientation: PaperOrientation
): { widthPt: number; heightPt: number } {
  const base =
    paperSize === 'a4'
      ? { w: 595.28, h: 841.89 }
      : { w: 612, h: 792 };
  return orientation === 'landscape'
    ? { widthPt: base.h, heightPt: base.w }
    : { widthPt: base.w, heightPt: base.h };
}

/**
 * Renders the printable calendar cleanly onto a high-DPI white canvas (2.5x points).
 */
export function renderCalendarToCanvas(config: CalendarConfig): HTMLCanvasElement {
  const { widthPt, heightPt } = getPaperDimensionsPt(config.paperSize, config.orientation);
  const scale = 2.5; // crisp ~180 DPI print quality
  const W = Math.round(widthPt * scale);
  const H = Math.round(heightPt * scale);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create canvas context.');

  const palette = CALENDAR_THEMES[config.theme];
  const holidays = getPresetHolidays(config.year, config.holidayPreset);
  const eventsByDate = new Map<string, CalendarEventItem[]>();
  for (const ev of config.events) {
    const list = eventsByDate.get(ev.dateKey) ?? [];
    list.push(ev);
    eventsByDate.set(ev.dateKey, list);
  }

  // White paper background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  const pad = Math.round(W * 0.04);
  const headerH = Math.round(H * 0.11);

  // Header Banner
  ctx.fillStyle = palette.headerBg;
  ctx.fillRect(pad, pad, W - pad * 2, headerH);
  if (config.theme === 'minimal') {
    ctx.strokeStyle = palette.borderHex;
    ctx.lineWidth = 3;
    ctx.strokeRect(pad, pad, W - pad * 2, headerH);
  }

  const defaultTitle =
    config.layout === 'yearly'
      ? `${config.year} Yearly Calendar`
      : config.layout === 'weekly'
        ? `Weekly Planner — ${MONTH_NAMES[config.month]} ${config.year}`
        : `${MONTH_NAMES[config.month]} ${config.year}`;
  const title = config.customTitle.trim() || defaultTitle;

  ctx.fillStyle = palette.headerText;
  ctx.font = `700 ${Math.round(headerH * 0.42)}px Inter, Arial, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.fillText(title, pad + 28, pad + headerH * 0.45);

  ctx.font = `500 ${Math.round(headerH * 0.19)}px Inter, Arial, sans-serif`;
  ctx.globalAlpha = 0.82;
  ctx.fillText(
    `${config.paperSize.toUpperCase()} · ${config.orientation.toUpperCase()}`,
    pad + 28,
    pad + headerH * 0.78
  );
  ctx.globalAlpha = 1;

  const contentTop = pad + headerH + 18;
  const contentBottom = H - pad;
  const contentH = contentBottom - contentTop;

  if (config.layout === 'monthly') {
    const notesWidth = config.includeNotes ? Math.round((W - pad * 2) * 0.22) : 0;
    const gridW = W - pad * 2 - (notesWidth > 0 ? notesWidth + 18 : 0);
    const weekColW = config.showWeekNumbers ? 56 : 0;
    const daysW = gridW - weekColW;
    const colW = daysW / 7;

    const weekdayHeaderH = 44;
    const rows = buildMonthGrid(config.year, config.month, config.weekStartsOn);
    const rowH = (contentH - weekdayHeaderH) / rows.length;
    const weekdayOrder = getWeekdayOrder(config.weekStartsOn);

    // Weekday header row
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(pad, contentTop, gridW, weekdayHeaderH);
    ctx.strokeStyle = palette.borderHex;
    ctx.lineWidth = 2;
    ctx.strokeRect(pad, contentTop, gridW, weekdayHeaderH);

    ctx.fillStyle = palette.accentHex;
    ctx.font = '700 20px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (config.showWeekNumbers) {
      ctx.fillText('WK', pad + weekColW / 2, contentTop + weekdayHeaderH / 2);
    }
    weekdayOrder.forEach((dow, cIdx) => {
      ctx.fillText(
        WEEKDAY_NAMES_SHORT[dow].toUpperCase(),
        pad + weekColW + cIdx * colW + colW / 2,
        contentTop + weekdayHeaderH / 2
      );
    });

    // Day cells
    rows.forEach((row, rIdx) => {
      const y = contentTop + weekdayHeaderH + rIdx * rowH;

      if (config.showWeekNumbers) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(pad, y, weekColW, rowH);
        ctx.strokeStyle = palette.borderHex;
        ctx.strokeRect(pad, y, weekColW, rowH);
        ctx.fillStyle = '#64748b';
        ctx.font = '600 18px Inter, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(String(getIsoWeekNumber(row[0].date)), pad + weekColW / 2, y + 26);
      }

      row.forEach((cell, cIdx) => {
        const x = pad + weekColW + cIdx * colW;
        ctx.fillStyle =
          config.highlightWeekends && cell.isWeekend && cell.inCurrentMonth
            ? palette.weekendBg
            : cell.inCurrentMonth
              ? '#ffffff'
              : '#f8fafc';
        ctx.fillRect(x, y, colW, rowH);
        ctx.strokeStyle = palette.borderHex;
        ctx.strokeRect(x, y, colW, rowH);

        // Day number
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = cell.inCurrentMonth ? '#0f172a' : '#94a3b8';
        ctx.font = '700 22px Inter, Arial, sans-serif';
        ctx.fillText(String(cell.day), x + 12, y + 10);

        // Holiday + Custom events
        let badgeY = y + 40;
        const holidayName = holidays.get(cell.dateKey);
        if (holidayName) {
          ctx.fillStyle = '#ffe4e6';
          ctx.fillRect(x + 8, badgeY, colW - 16, 24);
          ctx.fillStyle = '#9f1239';
          ctx.font = '600 14px Inter, Arial, sans-serif';
          ctx.fillText(holidayName.slice(0, 22), x + 12, badgeY + 5);
          badgeY += 28;
        }

        const dayEvents = eventsByDate.get(cell.dateKey) ?? [];
        for (const ev of dayEvents.slice(0, 3)) {
          if (badgeY + 24 > y + rowH - 6) break;
          const colors = EVENT_COLOR_HEX[ev.color];
          ctx.fillStyle = colors.bg;
          ctx.fillRect(x + 8, badgeY, colW - 16, 24);
          ctx.fillStyle = colors.text;
          ctx.font = '600 14px Inter, Arial, sans-serif';
          ctx.fillText(ev.title.slice(0, 22), x + 12, badgeY + 5);
          badgeY += 28;
        }
      });
    });

    // Notes sidebar
    if (notesWidth > 0) {
      const nx = pad + gridW + 18;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(nx, contentTop, notesWidth, contentH);
      ctx.strokeStyle = palette.borderHex;
      ctx.strokeRect(nx, contentTop, notesWidth, contentH);

      ctx.fillStyle = palette.accentHex;
      ctx.font = '700 22px Inter, Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('NOTES & GOALS', nx + 16, contentTop + 16);

      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.5;
      for (let ly = contentTop + 62; ly < contentBottom - 20; ly += 38) {
        ctx.beginPath();
        ctx.moveTo(nx + 16, ly);
        ctx.lineTo(nx + notesWidth - 16, ly);
        ctx.stroke();
      }
    }
  } else if (config.layout === 'weekly') {
    const cells = buildWeekDates(config.weekAnchorDate, config.weekStartsOn);
    const colW = (W - pad * 2) / 7;
    const headerRowH = 66;

    cells.forEach((cell, idx) => {
      const x = pad + idx * colW;
      ctx.fillStyle =
        config.highlightWeekends && cell.isWeekend ? palette.weekendBg : '#ffffff';
      ctx.fillRect(x, contentTop, colW, contentH);
      ctx.strokeStyle = palette.borderHex;
      ctx.lineWidth = 2;
      ctx.strokeRect(x, contentTop, colW, contentH);

      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(x, contentTop, colW, headerRowH);
      ctx.strokeRect(x, contentTop, colW, headerRowH);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = palette.accentHex;
      ctx.font = '700 20px Inter, Arial, sans-serif';
      ctx.fillText(
        `${WEEKDAY_NAMES_SHORT[cell.date.getDay()].toUpperCase()} · ${
          MONTH_NAMES[cell.date.getMonth()].slice(0, 3)
        } ${cell.day}`,
        x + colW / 2,
        contentTop + headerRowH / 2
      );

      let curY = contentTop + headerRowH + 14;
      const holidayName = holidays.get(cell.dateKey);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      if (holidayName) {
        ctx.fillStyle = '#ffe4e6';
        ctx.fillRect(x + 8, curY, colW - 16, 26);
        ctx.fillStyle = '#9f1239';
        ctx.font = '600 15px Inter, Arial, sans-serif';
        ctx.fillText(holidayName, x + 12, curY + 5);
        curY += 34;
      }

      for (const ev of eventsByDate.get(cell.dateKey) ?? []) {
        const colors = EVENT_COLOR_HEX[ev.color];
        ctx.fillStyle = colors.bg;
        ctx.fillRect(x + 8, curY, colW - 16, 26);
        ctx.fillStyle = colors.text;
        ctx.font = '600 15px Inter, Arial, sans-serif';
        ctx.fillText(ev.title.slice(0, 22), x + 12, curY + 5);
        curY += 32;
      }

      // Writing lines
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.5;
      for (let ly = Math.max(curY + 24, contentTop + headerRowH + 54); ly < contentBottom - 16; ly += 42) {
        ctx.beginPath();
        ctx.moveTo(x + 12, ly);
        ctx.lineTo(x + colW - 12, ly);
        ctx.stroke();
      }
    });
  } else {
    // Yearly 12-month grid (4x3 landscape, 3x4 portrait)
    const cols = config.orientation === 'landscape' ? 4 : 3;
    const rowsCount = config.orientation === 'landscape' ? 3 : 4;
    const gap = 18;
    const boxW = (W - pad * 2 - gap * (cols - 1)) / cols;
    const boxH = (contentH - gap * (rowsCount - 1)) / rowsCount;
    const weekdayOrder = getWeekdayOrder(config.weekStartsOn);

    for (let m = 0; m < 12; m++) {
      const col = m % cols;
      const row = Math.floor(m / cols);
      const bx = pad + col * (boxW + gap);
      const by = contentTop + row * (boxH + gap);

      ctx.strokeStyle = palette.borderHex;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx, by, boxW, boxH);

      ctx.fillStyle = palette.accentHex;
      ctx.font = '700 20px Inter, Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(MONTH_NAMES[m], bx + 12, by + 10);

      const miniTop = by + 40;
      const miniCellW = (boxW - 16) / 7;
      const grid = buildMonthGrid(config.year, m, config.weekStartsOn);
      const miniCellH = (boxH - 48) / (grid.length + 1);

      ctx.font = '700 13px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#64748b';
      weekdayOrder.forEach((dow, cIdx) => {
        ctx.fillText(
          WEEKDAY_NAMES_SHORT[dow][0],
          bx + 8 + cIdx * miniCellW + miniCellW / 2,
          miniTop + miniCellH / 2
        );
      });

      grid.forEach((weekRow, rIdx) => {
        weekRow.forEach((cell, cIdx) => {
          if (!cell.inCurrentMonth) return;
          const cx = bx + 8 + cIdx * miniCellW;
          const cy = miniTop + (rIdx + 1) * miniCellH;
          const hasHoliday = holidays.has(cell.dateKey);
          const hasEvent = eventsByDate.has(cell.dateKey);

          if (hasHoliday || hasEvent) {
            ctx.fillStyle = hasHoliday ? '#ffe4e6' : '#e0e7ff';
            ctx.fillRect(cx + 2, cy + 2, miniCellW - 4, miniCellH - 4);
          } else if (config.highlightWeekends && cell.isWeekend) {
            ctx.fillStyle = palette.weekendBg;
            ctx.fillRect(cx + 2, cy + 2, miniCellW - 4, miniCellH - 4);
          }

          ctx.fillStyle = hasHoliday ? '#9f1239' : '#0f172a';
          ctx.font = hasHoliday || hasEvent ? '700 14px Inter, Arial, sans-serif' : '500 14px Inter, Arial, sans-serif';
          ctx.fillText(String(cell.day), cx + miniCellW / 2, cy + miniCellH / 2);
        });
      });
    }
  }

  return canvas;
}

export async function exportCalendarPdf(config: CalendarConfig): Promise<void> {
  const canvas = renderCalendarToCanvas(config);
  const pngBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to render calendar PNG.'))),
      'image/png'
    );
  });
  const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
  const { widthPt, heightPt } = getPaperDimensionsPt(config.paperSize, config.orientation);

  const pdfDoc = await PDFDocument.create();
  const img = await pdfDoc.embedPng(pngBytes);
  const page = pdfDoc.addPage([widthPt, heightPt]);
  page.drawImage(img, { x: 0, y: 0, width: widthPt, height: heightPt });

  const bytes = await pdfDoc.save();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  triggerBlobDownload(
    new Blob([copy.buffer], { type: 'application/pdf' }),
    `calendar-${config.layout}-${config.year}.pdf`
  );
}

export async function exportCalendarPng(config: CalendarConfig): Promise<void> {
  const canvas = renderCalendarToCanvas(config);
  const pngBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to render calendar PNG.'))),
      'image/png'
    );
  });
  triggerBlobDownload(pngBlob, `calendar-${config.layout}-${config.year}.png`);
}
