import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  Printer,
  Trash2,
} from 'lucide-react';
import {
  buildMonthGrid,
  buildWeekDates,
  CALENDAR_THEMES,
  exportCalendarPdf,
  exportCalendarPng,
  getIsoWeekNumber,
  getPresetHolidays,
  getWeekdayOrder,
  MONTH_NAMES,
  toDateKey,
  WEEKDAY_NAMES_SHORT,
  type CalendarConfig,
  type CalendarEventItem,
  type CalendarLayout,
  type CalendarThemeId,
  type HolidayPreset,
  type PaperOrientation,
  type PaperSize,
} from './calendarEngine';

const EVENT_COLORS: Array<{ id: CalendarEventItem['color']; label: string; dot: string }> = [
  { id: 'indigo', label: 'Blue', dot: 'bg-indigo-600' },
  { id: 'emerald', label: 'Green', dot: 'bg-emerald-600' },
  { id: 'rose', label: 'Red', dot: 'bg-rose-600' },
  { id: 'amber', label: 'Amber', dot: 'bg-amber-500' },
];

export const CalendarGenerator: React.FC = () => {
  const now = new Date();
  const [layout, setLayout] = useState<CalendarLayout>('monthly');
  const [year, setYear] = useState<number>(now.getFullYear());
  const [month, setMonth] = useState<number>(now.getMonth());
  const [weekAnchorDate, setWeekAnchorDate] = useState<string>(
    toDateKey(now.getFullYear(), now.getMonth(), now.getDate())
  );
  const [weekStartsOn, setWeekStartsOn] = useState<0 | 1>(1);
  const [paperSize, setPaperSize] = useState<PaperSize>('a4');
  const [orientation, setOrientation] = useState<PaperOrientation>('landscape');
  const [theme, setTheme] = useState<CalendarThemeId>('indigo');
  const [customTitle, setCustomTitle] = useState('');
  const [showWeekNumbers, setShowWeekNumbers] = useState(false);
  const [highlightWeekends, setHighlightWeekends] = useState(true);
  const [includeNotes, setIncludeNotes] = useState(true);
  const [holidayPreset, setHolidayPreset] = useState<HolidayPreset>('india');

  const [events, setEvents] = useState<CalendarEventItem[]>([
    {
      id: 'sample-1',
      dateKey: toDateKey(now.getFullYear(), now.getMonth(), Math.min(28, now.getDate())),
      title: 'Team Sync',
      color: 'indigo',
    },
  ]);

  // Quick event editor state
  const [selectedDateKey, setSelectedDateKey] = useState<string>(
    toDateKey(now.getFullYear(), now.getMonth(), now.getDate())
  );
  const [eventTitleInput, setEventTitleInput] = useState('');
  const [eventColor, setEventColor] = useState<CalendarEventItem['color']>('indigo');
  const [exporting, setExporting] = useState(false);

  const config: CalendarConfig = useMemo(
    () => ({
      layout,
      year,
      month,
      weekAnchorDate,
      weekStartsOn,
      paperSize,
      orientation,
      theme,
      customTitle,
      showWeekNumbers,
      highlightWeekends,
      includeNotes,
      holidayPreset,
      events,
    }),
    [
      customTitle,
      events,
      highlightWeekends,
      holidayPreset,
      includeNotes,
      layout,
      month,
      orientation,
      paperSize,
      showWeekNumbers,
      theme,
      weekAnchorDate,
      weekStartsOn,
      year,
    ]
  );

  const palette = CALENDAR_THEMES[theme];
  const holidays = useMemo(
    () => getPresetHolidays(year, holidayPreset),
    [holidayPreset, year]
  );

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEventItem[]>();
    for (const ev of events) {
      const list = map.get(ev.dateKey) ?? [];
      list.push(ev);
      map.set(ev.dateKey, list);
    }
    return map;
  }, [events]);

  const monthRows = useMemo(
    () => buildMonthGrid(year, month, weekStartsOn),
    [month, weekStartsOn, year]
  );

  const weekCells = useMemo(
    () => buildWeekDates(weekAnchorDate, weekStartsOn),
    [weekAnchorDate, weekStartsOn]
  );

  const weekdayOrder = useMemo(() => getWeekdayOrder(weekStartsOn), [weekStartsOn]);

  const handleAddEvent = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = eventTitleInput.trim();
    if (!clean || !selectedDateKey) return;
    setEvents((prev) => [
      ...prev,
      {
        id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        dateKey: selectedDateKey,
        title: clean,
        color: eventColor,
      },
    ]);
    setEventTitleInput('');
  };

  const handleStepMonth = (delta: number) => {
    const next = new Date(year, month + delta, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth());
  };

  const handleExportPdf = async () => {
    setExporting(true);
    try {
      await exportCalendarPdf(config);
    } finally {
      setExporting(false);
    }
  };

  const handleExportPng = async () => {
    setExporting(true);
    try {
      await exportCalendarPng(config);
    } finally {
      setExporting(false);
    }
  };

  const displayTitle =
    customTitle.trim() ||
    (layout === 'yearly'
      ? `${year} Yearly Calendar`
      : layout === 'weekly'
        ? `Weekly Planner — ${MONTH_NAMES[month]} ${year}`
        : `${MONTH_NAMES[month]} ${year}`);

  return (
    <div className="space-y-5">
      {/* Configuration Bar (Hidden on Print) */}
      <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          {/* Layout Tabs */}
          <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
            {(
              [
                { id: 'monthly', label: 'Monthly Planner' },
                { id: 'weekly', label: 'Weekly Schedule' },
                { id: 'yearly', label: 'Full Year (12 Months)' },
              ] as Array<{ id: CalendarLayout; label: string }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setLayout(item.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  layout === item.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Export Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <Printer className="h-3.5 w-3.5" />
              Print
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportPng()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              PNG
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportPdf()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow shadow-indigo-600/20 hover:bg-indigo-500 disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              {exporting ? 'Generating...' : 'Download Print PDF'}
            </button>
          </div>
        </div>

        {/* Date, Paper & Theme Settings */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {layout === 'weekly' ? (
            <label className="space-y-1 text-xs text-slate-400 lg:col-span-2">
              <span>Week Containing Date</span>
              <input
                type="date"
                value={weekAnchorDate}
                onChange={(e) => {
                  setWeekAnchorDate(e.target.value);
                  const d = new Date(`${e.target.value}T00:00:00`);
                  if (!Number.isNaN(d.getTime())) {
                    setYear(d.getFullYear());
                    setMonth(d.getMonth());
                  }
                }}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </label>
          ) : (
            <div className="space-y-1 text-xs text-slate-400 lg:col-span-2">
              <span>{layout === 'yearly' ? 'Year' : 'Month & Year'}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    layout === 'yearly' ? setYear((y) => y - 1) : handleStepMonth(-1)
                  }
                  className="rounded-lg border border-slate-800 bg-slate-950 p-2 text-slate-300 hover:border-slate-600"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                {layout === 'monthly' && (
                  <select
                    value={month}
                    onChange={(e) => setMonth(Number(e.target.value))}
                    className="flex-1 rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    {MONTH_NAMES.map((name, idx) => (
                      <option key={name} value={idx}>
                        {name}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  type="number"
                  value={year}
                  min={1970}
                  max={2100}
                  onChange={(e) => setYear(Number(e.target.value) || now.getFullYear())}
                  className="w-20 rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-2 text-center text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    layout === 'yearly' ? setYear((y) => y + 1) : handleStepMonth(1)
                  }
                  className="rounded-lg border border-slate-800 bg-slate-950 p-2 text-slate-300 hover:border-slate-600"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <label className="space-y-1 text-xs text-slate-400">
            <span>Custom Header Title</span>
            <input
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Optional custom title"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
            />
          </label>

          <label className="space-y-1 text-xs text-slate-400">
            <span>Theme</span>
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value as CalendarThemeId)}
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
            >
              {Object.values(CALENDAR_THEMES).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs text-slate-400">
            <span>Holidays</span>
            <select
              value={holidayPreset}
              onChange={(e) => setHolidayPreset(e.target.value as HolidayPreset)}
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="india">India Public Holidays</option>
              <option value="us">US Federal Holidays</option>
              <option value="none">No Preset Holidays</option>
            </select>
          </label>

          <div className="space-y-1 text-xs text-slate-400">
            <span>Paper &amp; Orientation</span>
            <div className="flex gap-1.5">
              <select
                value={paperSize}
                onChange={(e) => setPaperSize(e.target.value as PaperSize)}
                className="w-1/2 rounded-xl border border-slate-800 bg-slate-950 px-2 py-2 text-xs text-slate-100"
              >
                <option value="a4">A4</option>
                <option value="letter">Letter</option>
              </select>
              <select
                value={orientation}
                onChange={(e) => setOrientation(e.target.value as PaperOrientation)}
                className="w-1/2 rounded-xl border border-slate-800 bg-slate-950 px-2 py-2 text-xs text-slate-100"
              >
                <option value="landscape">Landscape</option>
                <option value="portrait">Portrait</option>
              </select>
            </div>
          </div>
        </div>

        {/* Toggles + Custom Event Creator */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <label className="flex items-center gap-1.5">
              <span className="text-slate-400">Start Week:</span>
              <select
                value={weekStartsOn}
                onChange={(e) => setWeekStartsOn(Number(e.target.value) as 0 | 1)}
                className="rounded-lg border border-slate-800 bg-slate-950 px-2 py-1 text-xs text-slate-100"
              >
                <option value={1}>Monday</option>
                <option value={0}>Sunday</option>
              </select>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={highlightWeekends}
                onChange={(e) => setHighlightWeekends(e.target.checked)}
                className="h-3.5 w-3.5 accent-indigo-500"
              />
              <span>Highlight Weekends</span>
            </label>
            {layout === 'monthly' && (
              <>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={showWeekNumbers}
                    onChange={(e) => setShowWeekNumbers(e.target.checked)}
                    className="h-3.5 w-3.5 accent-indigo-500"
                  />
                  <span>Week Numbers</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeNotes}
                    onChange={(e) => setIncludeNotes(e.target.checked)}
                    className="h-3.5 w-3.5 accent-indigo-500"
                  />
                  <span>Notes Column</span>
                </label>
              </>
            )}
          </div>

          {/* Add Custom Event Form */}
          <form onSubmit={handleAddEvent} className="flex flex-wrap items-center gap-2">
            <CalendarDays className="h-4 w-4 text-indigo-400" />
            <input
              type="date"
              value={selectedDateKey}
              onChange={(e) => setSelectedDateKey(e.target.value)}
              className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-xs text-slate-100"
            />
            <input
              type="text"
              value={eventTitleInput}
              onChange={(e) => setEventTitleInput(e.target.value)}
              placeholder="Add event / birthday / deadline..."
              className="w-48 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <div className="flex items-center gap-1">
              {EVENT_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setEventColor(c.id)}
                  className={`h-5 w-5 rounded-full ${c.dot} ${
                    eventColor === c.id ? 'ring-2 ring-white' : 'opacity-60'
                  }`}
                  title={c.label}
                />
              ))}
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
          </form>
        </div>

        {/* Event Chips */}
        {events.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800 pt-2.5">
            <span className="text-[11px] text-slate-400">Custom Events:</span>
            {events.map((ev) => (
              <span
                key={ev.id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] text-slate-200"
              >
                <span className="font-mono text-slate-400">{ev.dateKey}</span>
                <span>{ev.title}</span>
                <button
                  type="button"
                  onClick={() => setEvents((prev) => prev.filter((x) => x.id !== ev.id))}
                  className="text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Live Printable White-Paper Preview */}
      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/40 p-4 print:border-0 print:bg-white print:p-0">
        <div
          className={`printable-calendar-sheet mx-auto rounded-xl bg-white p-6 text-slate-900 shadow-2xl print:rounded-none print:p-2 print:shadow-none ${
            orientation === 'landscape' ? 'min-w-[820px] max-w-[1060px]' : 'min-w-[600px] max-w-[760px]'
          }`}
        >
          {/* Header Banner */}
          <div
            style={{
              backgroundColor: palette.headerBg,
              color: palette.headerText,
              border: theme === 'minimal' ? `2px solid ${palette.borderHex}` : undefined,
            }}
            className="mb-4 flex items-center justify-between rounded-lg px-5 py-3.5"
          >
            <div>
              <h2 className="text-xl font-bold tracking-tight">{displayTitle}</h2>
              <p className="text-[11px] opacity-80 print:hidden">
                Click any date cell below to select it and add custom events
              </p>
            </div>
            <span className="text-xs font-semibold uppercase opacity-80">
              {paperSize.toUpperCase()} · {orientation}
            </span>
          </div>

          {/* Monthly Preview */}
          {layout === 'monthly' && (
            <div className="flex gap-4">
              <div className="flex-1 overflow-hidden rounded-lg border border-slate-300">
                <div
                  className={`grid bg-slate-50 text-center text-xs font-bold uppercase ${
                    showWeekNumbers ? 'grid-cols-[44px_repeat(7,minmax(0,1fr))]' : 'grid-cols-7'
                  }`}
                  style={{ color: palette.accentHex }}
                >
                  {showWeekNumbers && (
                    <div className="border-r border-b border-slate-300 py-2">Wk</div>
                  )}
                  {weekdayOrder.map((dow) => (
                    <div
                      key={dow}
                      className="border-r border-b border-slate-300 py-2 last:border-r-0"
                    >
                      {WEEKDAY_NAMES_SHORT[dow]}
                    </div>
                  ))}
                </div>

                {monthRows.map((row, rIdx) => (
                  <div
                    key={rIdx}
                    className={`grid ${
                      showWeekNumbers
                        ? 'grid-cols-[44px_repeat(7,minmax(0,1fr))]'
                        : 'grid-cols-7'
                    }`}
                  >
                    {showWeekNumbers && (
                      <div className="flex items-start justify-center border-r border-b border-slate-300 bg-slate-50 pt-2 text-[11px] font-semibold text-slate-500">
                        {getIsoWeekNumber(row[0].date)}
                      </div>
                    )}
                    {row.map((cell) => {
                      const holidayName = holidays.get(cell.dateKey);
                      const cellEvents = eventsByDate.get(cell.dateKey) ?? [];
                      const isPicked = selectedDateKey === cell.dateKey;
                      return (
                        <button
                          key={cell.dateKey}
                          type="button"
                          onClick={() => setSelectedDateKey(cell.dateKey)}
                          style={{
                            backgroundColor:
                              highlightWeekends && cell.isWeekend && cell.inCurrentMonth
                                ? palette.weekendBg
                                : cell.inCurrentMonth
                                  ? '#ffffff'
                                  : '#f8fafc',
                          }}
                          className={`flex min-h-[90px] flex-col items-stretch border-r border-b border-slate-300 p-1.5 text-left transition last:border-r-0 hover:bg-indigo-50/40 ${
                            isPicked ? 'ring-2 ring-inset ring-indigo-500 print:ring-0' : ''
                          }`}
                        >
                          <span
                            className={`text-xs font-bold ${
                              cell.inCurrentMonth ? 'text-slate-900' : 'text-slate-400'
                            }`}
                          >
                            {cell.day}
                          </span>
                          <div className="mt-1 space-y-1">
                            {holidayName && (
                              <div className="truncate rounded bg-rose-100 px-1 py-0.5 text-[10px] font-semibold text-rose-800">
                                {holidayName}
                              </div>
                            )}
                            {cellEvents.map((ev) => (
                              <div
                                key={ev.id}
                                className={`truncate rounded px-1 py-0.5 text-[10px] font-semibold ${
                                  ev.color === 'emerald'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : ev.color === 'rose'
                                      ? 'bg-rose-100 text-rose-800'
                                      : ev.color === 'amber'
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-indigo-100 text-indigo-800'
                                }`}
                              >
                                {ev.title}
                              </div>
                            ))}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>

              {includeNotes && (
                <div className="w-48 shrink-0 rounded-lg border border-slate-300 p-3">
                  <div
                    className="mb-3 text-xs font-bold uppercase"
                    style={{ color: palette.accentHex }}
                  >
                    Notes &amp; Goals
                  </div>
                  <div className="space-y-6">
                    {Array.from({ length: 12 }).map((_, i) => (
                      <div key={i} className="border-b border-slate-200" />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Weekly Preview */}
          {layout === 'weekly' && (
            <div className="grid grid-cols-7 overflow-hidden rounded-lg border border-slate-300">
              {weekCells.map((cell) => {
                const holidayName = holidays.get(cell.dateKey);
                const cellEvents = eventsByDate.get(cell.dateKey) ?? [];
                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => setSelectedDateKey(cell.dateKey)}
                    style={{
                      backgroundColor:
                        highlightWeekends && cell.isWeekend ? palette.weekendBg : '#ffffff',
                    }}
                    className="flex min-h-[380px] flex-col border-r border-slate-300 text-left last:border-r-0"
                  >
                    <div
                      className="w-full border-b border-slate-300 bg-slate-50 px-2 py-2.5 text-center text-xs font-bold"
                      style={{ color: palette.accentHex }}
                    >
                      {WEEKDAY_NAMES_SHORT[cell.date.getDay()]} ·{' '}
                      {MONTH_NAMES[cell.date.getMonth()].slice(0, 3)} {cell.day}
                    </div>
                    <div className="w-full flex-1 space-y-1.5 p-2">
                      {holidayName && (
                        <div className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800">
                          {holidayName}
                        </div>
                      )}
                      {cellEvents.map((ev) => (
                        <div
                          key={ev.id}
                          className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800"
                        >
                          {ev.title}
                        </div>
                      ))}
                      <div className="space-y-6 pt-3">
                        {Array.from({ length: 9 }).map((_, idx) => (
                          <div key={idx} className="border-b border-slate-200" />
                        ))}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Yearly 12-Month Preview */}
          {layout === 'yearly' && (
            <div
              className={`grid gap-3 ${
                orientation === 'landscape' ? 'grid-cols-4' : 'grid-cols-3'
              }`}
            >
              {MONTH_NAMES.map((mName, mIdx) => {
                const grid = buildMonthGrid(year, mIdx, weekStartsOn);
                return (
                  <div key={mName} className="rounded-lg border border-slate-300 p-2">
                    <div
                      className="mb-1.5 text-xs font-bold"
                      style={{ color: palette.accentHex }}
                    >
                      {mName}
                    </div>
                    <div className="grid grid-cols-7 text-center text-[9px] font-bold text-slate-500">
                      {weekdayOrder.map((dow) => (
                        <div key={dow}>{WEEKDAY_NAMES_SHORT[dow][0]}</div>
                      ))}
                    </div>
                    <div className="mt-0.5 space-y-0.5">
                      {grid.map((weekRow, rIdx) => (
                        <div key={rIdx} className="grid grid-cols-7 text-center text-[10px]">
                          {weekRow.map((cell) => {
                            if (!cell.inCurrentMonth) {
                              return <div key={cell.dateKey} className="py-0.5" />;
                            }
                            const isHoliday = holidays.has(cell.dateKey);
                            const hasEv = eventsByDate.has(cell.dateKey);
                            return (
                              <button
                                key={cell.dateKey}
                                type="button"
                                onClick={() => setSelectedDateKey(cell.dateKey)}
                                title={holidays.get(cell.dateKey) || undefined}
                                className={`rounded py-0.5 ${
                                  isHoliday
                                    ? 'bg-rose-100 font-bold text-rose-800'
                                    : hasEv
                                      ? 'bg-indigo-100 font-bold text-indigo-800'
                                      : highlightWeekends && cell.isWeekend
                                        ? 'bg-slate-100 text-slate-600'
                                        : 'text-slate-800'
                                }`}
                              >
                                {cell.day}
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
