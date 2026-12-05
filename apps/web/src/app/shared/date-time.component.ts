import { Component, DestroyRef, ElementRef, HostListener, forwardRef, inject, input, signal } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { safeAreaInsets } from './safe-area';

interface CalendarDay {
  key: string;
  label: string;
  day: number;
  currentMonth: boolean;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dateKey(date: Date): string {
  return `${date.getFullYear().toString().padStart(4, '0')}-${(date.getMonth() + 1).toString().padStart(2, '0')}-${date.getDate().toString().padStart(2, '0')}`;
}

export function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(12, 0, 0, 0);
  return dateKey(date) === value ? date : null;
}

function parseDateInput(value: string): Date | null {
  const iso = parseDate(value.trim());
  if (iso) return iso;
  const match = /^([a-z]{3})\s+(\d{1,2}),?\s+(\d{4})$/i.exec(value.trim());
  if (!match) return null;
  const month = MONTHS.findIndex((name) => name.toLowerCase() === match[1].toLowerCase()) + 1;
  return parseDate(`${match[3]}-${String(month).padStart(2, '0')}-${match[2].padStart(2, '0')}`);
}

function displayDate(date: Date): string {
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear().toString().padStart(4, '0')}`;
}

function parseTimeInput(value: string): string | null {
  const input = value.trim();
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(input)) return input;
  const match = /^(1[0-2]|0?[1-9]):([0-5]\d)\s*(am|pm)$/i.exec(input);
  if (!match) return null;
  const hour = Number(match[1]) % 12 + (match[3].toLowerCase() === 'pm' ? 12 : 0);
  return `${String(hour).padStart(2, '0')}:${match[2]}`;
}

function displayTime(value: string): string {
  const hour = Number(value.slice(0, 2));
  return `${hour % 12 || 12}:${value.slice(3, 5)} ${hour < 12 ? 'AM' : 'PM'}`;
}

@Component({
  selector: 'app-date-time',
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => DateTimeComponent), multi: true }],
  styleUrl: './date-time.css',
  template: `
    <div class="date-time-fields" [class.date-time-fields--session]="sessionEditor()">
      <div class="date-field">
        <label [for]="dateId()">{{ dateLabel() }} @if (sessionEditor()) { <span class="vf-required" aria-hidden="true">Required</span> }</label>
        <div class="date-input">
          <input [id]="dateId()" [attr.aria-label]="dateLabel()" type="text" placeholder="Dec 4, 2026" [required]="required()"
            [value]="dateInput()" [disabled]="disabled()" [attr.aria-invalid]="invalid() && !validDate()"
            [attr.aria-describedby]="describedBy()" (input)="changeDate($event)" (blur)="blurDate()" />
          <button type="button" class="calendar-toggle" [disabled]="disabled()"
            [attr.aria-label]="calendarLabel()" [attr.aria-expanded]="open()"
            [attr.aria-controls]="open() ? dateId() + '-calendar' : null" (click)="toggle()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v14H4zM4 10h16M8 3v6M16 3v6" /></svg>
          </button>
        </div>
      </div>
      @if (!dateOnly()) {
        <div class="time-field">
          <label for="history-time">Time (AM/PM) @if (sessionEditor()) { <span class="vf-required" aria-hidden="true">Required</span> }</label>
          <input id="history-time" aria-label="Time (AM/PM)" type="text" placeholder="1:25 PM" required [value]="timeInput()" [disabled]="disabled()"
            [attr.aria-invalid]="invalid() && !validTime()" [attr.aria-describedby]="describedBy()"
            (input)="changeTime($event)" (blur)="blurTime()" />
        </div>
      }
    </div>
    @if (open()) {
      <section [id]="dateId() + '-calendar'" class="calendar" popover="manual"
        aria-label="Choose a date" (keydown.escape)="close($event)">
        <div class="calendar-heading">
          <button type="button" aria-label="Previous month" (click)="changeMonth(-1)">‹</button>
          <strong aria-live="polite">{{ monthLabel() }}</strong>
          <button type="button" aria-label="Next month" (click)="changeMonth(1)">›</button>
        </div>
        <div class="calendar-weekdays" aria-hidden="true">
          @for (day of weekdays; track day) { <span>{{ day }}</span> }
        </div>
        <div class="calendar-days">
          @for (day of days(); track day.key) {
            <button type="button" [attr.aria-label]="day.label"
              [attr.aria-pressed]="day.key === date()" [attr.tabindex]="day.key === focused() ? 0 : -1"
              [class.outside-month]="!day.currentMonth" [class.selected]="day.key === date()"
              (click)="select(day.key)" (keydown)="dayKeydown($event, day.key)">
              {{ day.day }}
            </button>
          }
        </div>
      </section>
    }
  `,
})
export class DateTimeComponent implements ControlValueAccessor {
  readonly invalid = input<boolean | null>(null);
  readonly describedBy = input<string | null>(null);
  readonly dateOnly = input(false);
  readonly sessionEditor = input(false);
  readonly dateId = input('history-date');
  readonly dateLabel = input('Date');
  readonly calendarLabel = input('Choose date from calendar');
  readonly required = input(true);
  readonly date = signal('');
  readonly time = signal('');
  readonly dateInput = signal('');
  readonly timeInput = signal('');
  readonly disabled = signal(false);
  readonly open = signal(false);
  readonly focused = signal('');
  readonly days = signal<CalendarDay[]>([]);
  readonly monthLabel = signal('');
  readonly weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  private readonly element: ElementRef<HTMLElement> = inject(ElementRef);
  private month = new Date();
  private change: (value: string) => void = () => {};
  touched: () => void = () => {};

  constructor() {
    const reposition = () => {
      if (!this.open()) return;
      if (!this.element.nativeElement.getClientRects().length) this.open.set(false);
      else this.positionCalendar();
    };
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    });
  }

  writeValue(value: string | null): void {
    const [date = '', time = ''] = (value ?? '').split('T');
    this.date.set(date);
    this.time.set(time.slice(0, 5));
    const parsedDate = parseDate(date);
    this.dateInput.set(parsedDate ? displayDate(parsedDate) : date);
    const parsedTime = parseTimeInput(time.slice(0, 5));
    this.timeInput.set(parsedTime ? displayTime(parsedTime) : time.slice(0, 5));
    this.open.set(false);
  }
  registerOnChange(fn: (value: string) => void): void { this.change = fn; }
  registerOnTouched(fn: () => void): void { this.touched = fn; }
  setDisabledState(value: boolean): void { this.disabled.set(value); if (value) this.open.set(false); }
  validDate(): boolean { return !!parseDate(this.date()); }
  validTime(): boolean { return /^([01]\d|2[0-3]):[0-5]\d$/.test(this.time()); }
  focusInvalid(): void {
    const id = this.validDate() && !this.dateOnly() ? 'history-time' : this.dateId();
    this.element.nativeElement.querySelector<HTMLElement>(`#${id}`)?.focus();
  }

  changeDate(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.dateInput.set(value);
    const parsed = parseDateInput(value);
    this.date.set(parsed ? dateKey(parsed) : value);
    this.emit();
  }
  changeTime(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.timeInput.set(value);
    this.time.set(parseTimeInput(value) ?? '');
    this.emit();
  }
  blurDate(): void {
    const parsed = parseDate(this.date());
    if (parsed) this.dateInput.set(displayDate(parsed));
    this.touched();
  }
  blurTime(): void {
    if (this.validTime()) this.timeInput.set(displayTime(this.time()));
    this.touched();
  }
  private emit(): void {
    this.change(this.dateOnly() ? this.date() :
      this.validDate() && this.validTime() ? `${this.date()}T${this.time()}` : '');
  }
  @HostListener('document:pointerdown', ['$event'])
  closeOutside(event: PointerEvent): void {
    if (!this.element.nativeElement.contains(event.target as Node)) this.open.set(false);
  }
  @HostListener('focusout', ['$event'])
  closeOnFocusOut(event: FocusEvent): void {
    if (event.relatedTarget instanceof Node && !this.element.nativeElement.contains(event.relatedTarget)) {
      this.open.set(false);
    }
  }
  toggle(): void {
    if (this.open()) { this.open.set(false); return; }
    const selected = parseDate(this.date()) ?? new Date();
    this.month = new Date(selected.getFullYear(), selected.getMonth(), 1);
    this.focused.set(dateKey(selected));
    this.renderDays();
    this.open.set(true);
    requestAnimationFrame(() => {
      if (!this.open()) return;
      const calendar = this.element.nativeElement.querySelector<HTMLElement>('.calendar');
      if (!calendar) return;
      if (typeof calendar.showPopover === 'function') calendar.showPopover();
      this.positionCalendar();
      this.focusDay();
    });
  }
  close(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.open.set(false);
    this.element.nativeElement.querySelector<HTMLButtonElement>('.calendar-toggle')?.focus();
  }
  changeMonth(amount: number): void {
    const current = parseDate(this.focused()) ?? new Date();
    const day = current.getDate();
    current.setDate(1);
    current.setMonth(current.getMonth() + amount);
    current.setDate(Math.min(day, new Date(current.getFullYear(), current.getMonth() + 1, 0).getDate()));
    this.month = new Date(current.getFullYear(), current.getMonth(), 1);
    this.focused.set(dateKey(current));
    this.renderDays();
  }
  select(value: string): void {
    this.date.set(value);
    const parsed = parseDate(value);
    if (parsed) this.dateInput.set(displayDate(parsed));
    this.emit();
    this.touched();
    this.open.set(false);
    this.element.nativeElement.querySelector<HTMLButtonElement>('.calendar-toggle')?.focus();
  }
  dayKeydown(event: KeyboardEvent, key: string): void {
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const date = parseDate(key);
    if (!date) return;
    if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      this.changeMonth(event.key === 'PageUp' ? -1 : 1);
      this.focusDay();
      return;
    }
    const offset = offsets[event.key] ?? (event.key === 'Home' ? -date.getDay() : event.key === 'End' ? 6 - date.getDay() : null);
    if (offset === null) return;
    event.preventDefault();
    date.setDate(date.getDate() + offset);
    this.month = new Date(date.getFullYear(), date.getMonth(), 1);
    this.focused.set(dateKey(date));
    this.renderDays();
    this.focusDay();
  }
  private focusDay(): void {
    requestAnimationFrame(() => {
      const day = this.element.nativeElement.querySelector<HTMLButtonElement>('.calendar-days button[tabindex="0"]');
      const calendar = this.element.nativeElement.querySelector<HTMLElement>('.calendar');
      if (!day || !calendar) return;
      day.focus({ preventScroll: true });
      const dayRect = day.getBoundingClientRect();
      const calendarRect = calendar.getBoundingClientRect();
      if (dayRect.bottom > calendarRect.bottom) calendar.scrollTop += dayRect.bottom - calendarRect.bottom;
      if (dayRect.top < calendarRect.top) calendar.scrollTop -= calendarRect.top - dayRect.top;
    });
  }
  private positionCalendar(): void {
    const calendar = this.element.nativeElement.querySelector<HTMLElement>('.calendar');
    const trigger = this.element.nativeElement.querySelector<HTMLElement>('.date-input');
    if (!calendar || !trigger || (typeof calendar.showPopover === 'function' && !calendar.matches(':popover-open'))) return;
    const rect = trigger.getBoundingClientRect();
    const width = calendar.offsetWidth;
    const height = calendar.offsetHeight;
    const margin = 8;
    const safe = safeAreaInsets();
    const below = window.innerHeight - safe.bottom - rect.bottom - margin;
    const above = rect.top - safe.top - margin;
    const top = below >= height || below >= above ? rect.bottom + 4 : rect.top - height - 4;
    calendar.style.left = `${Math.max(safe.left + margin, Math.min(rect.left, window.innerWidth - safe.right - width - margin))}px`;
    calendar.style.top = `${Math.max(safe.top + margin, Math.min(top, window.innerHeight - safe.bottom - height - margin))}px`;
  }
  private renderDays(): void {
    this.monthLabel.set(this.month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }));
    const first = new Date(this.month.getFullYear(), this.month.getMonth(), 1);
    first.setDate(1 - first.getDay());
    this.days.set(Array.from({ length: 42 }, (_, index) => {
      const date = new Date(first);
      date.setDate(first.getDate() + index);
      return {
        key: dateKey(date),
        label: date.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
        day: date.getDate(),
        currentMonth: date.getMonth() === this.month.getMonth(),
      };
    }));
  }
}
