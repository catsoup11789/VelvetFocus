import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { catchError, finalize, of, Subject, switchMap } from 'rxjs';
import { apiErrorMessage } from '../core/api-error-message';
import { AnalyticsService, type AnalyticsSummary } from '../core/analytics/analytics.service';
import { SelectComponent } from '../shared/select.component';
import { DateTimeComponent, parseDate } from '../shared/date-time.component';

@Component({
  selector: 'app-stats',
  imports: [DatePipe, ReactiveFormsModule, RouterLink, SelectComponent, DateTimeComponent],
  templateUrl: './stats.html',
  styleUrl: './stats.css',
})
export class StatsComponent {
  readonly rangeOptions = [
    { value: 'this', label: 'This week' }, { value: 'last', label: 'Last week' },
    { value: 'custom', label: 'Choose a week' },
  ];
  private readonly analytics = inject(AnalyticsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);
  private readonly reloads = new Subject<void>();
  readonly filters = this.fb.nonNullable.group({ range: 'this', week: '' });
  readonly loading = signal(false);
  readonly error = signal('');
  readonly summary = signal<AnalyticsSummary | null>(null);
  readonly selectingWeek = signal(false);
  readonly today = signal(dateKey(new Date()));
  readonly start = signal(weekStart(new Date()));
  readonly end = computed(() => addDays(this.start(), 7));
  readonly lastDay = computed(() => addDays(this.start(), 6));
  readonly days = computed(() => {
    const summary = this.summary();
    return Array.from({ length: 7 }, (_, index) => {
      const date = addDays(this.start(), index);
      const key = dateKey(date);
      return { date, minutes: summary?.daily.find((day) => day.date === key)?.minutes ?? 0 };
    });
  });
  readonly maxMinutes = computed(() => Math.max(1, ...this.days().map((day) => day.minutes)));
  readonly chartStep = computed(() => {
    const raw = this.maxMinutes() / 4;
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    const normalized = raw / magnitude;
    return Math.max(1, (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10) * magnitude);
  });
  readonly chartTicks = computed(() => Array.from({ length: 5 }, (_, index) => this.chartStep() * (4 - index)));
  readonly activeDays = computed(() => this.days().filter((day) => day.minutes > 0).length);
  readonly categorySegments = computed(() => {
    const result = this.summary();
    if (!result || result.totalMinutes <= 0) return [];
    const categories = result.categories.filter((category) => category.minutes > 0);
    const gap = categories.length > 1
      ? Math.min(1.2, Math.min(...categories.map((category) => category.minutes / result.totalMinutes * 100)) / 2)
      : 0;
    let start = 0;
    return categories.map((category) => {
      const share = category.minutes / result.totalMinutes * 100;
      const segment = { category, length: share - gap, offset: -(start + gap / 2) };
      start += share;
      return segment;
    });
  });
  readonly topDay = computed(() =>
    this.days().reduce((best, day) => (day.minutes > best.minutes ? day : best)),
  );

  constructor() {
    let midnightTimer: number;
    const updateToday = () => {
      window.clearTimeout(midnightTimer);
      const now = new Date();
      this.today.set(dateKey(now));
      const tomorrow = new Date(now);
      tomorrow.setHours(24, 0, 0, 0);
      midnightTimer = window.setTimeout(updateToday, tomorrow.getTime() - now.getTime());
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') updateToday();
    };
    updateToday();
    document.addEventListener('visibilitychange', onVisibilityChange);
    this.destroyRef.onDestroy(() => {
      window.clearTimeout(midnightTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    });
    this.reloads
      .pipe(
        switchMap(() => {
          if (this.selectingWeek()) {
            this.loading.set(false);
            this.error.set('');
            return of(null);
          }
          this.loading.set(true);
          this.error.set('');
          this.summary.set(null);
          return this.analytics
            .summary(
              this.start().toISOString(),
              this.end().toISOString(),
              Intl.DateTimeFormat().resolvedOptions().timeZone,
            )
            .pipe(
              catchError((error: unknown) => {
                this.error.set(apiErrorMessage(error, 'We couldn’t load your stats. Try again.'));
                return of(null);
              }),
              finalize(() => this.loading.set(false)),
            );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => this.summary.set(result));
    this.filters.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      const values = this.filters.getRawValue();
      if (values.range === 'custom') {
        const selected = parseDate(values.week);
        if (!selected) {
          this.selectingWeek.set(true);
          this.summary.set(null);
          this.reload();
          return;
        }
        this.start.set(weekStart(selected));
      } else {
        this.start.set(addDays(weekStart(new Date()), values.range === 'last' ? -7 : 0));
      }
      this.selectingWeek.set(false);
      this.reload();
    });
    this.reload();
  }

  reload(): void {
    this.reloads.next();
  }
  hours(minutes: number): string {
    return (minutes / 60).toLocaleString(undefined, { maximumFractionDigits: 2 });
  }
  duration(minutes: number): string {
    const hours = Math.floor(minutes / 60);
    return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
  }
  percent(minutes: number, total: number): number {
    return total ? Math.round((minutes / total) * 100) : 0;
  }
  color(name: string): string {
    const category = name.trim().toLowerCase();
    return ['coding', 'homework', 'reading'].includes(category) ? category : 'custom';
  }
}

function weekStart(date: Date): Date {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  result.setDate(result.getDate() - ((result.getDay() + 6) % 7));
  return result;
}
function addDays(date: Date, count: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + count);
  return result;
}
function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
