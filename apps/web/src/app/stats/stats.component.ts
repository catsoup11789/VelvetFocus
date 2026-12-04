import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { catchError, finalize, of, Subject, switchMap } from 'rxjs';
import { apiErrorMessage } from '../core/api-error-message';
import { AnalyticsService, type AnalyticsSummary } from '../core/analytics/analytics.service';
import { SiteHeaderComponent } from '../shared/site-header.component';

@Component({
  selector: 'app-stats',
  imports: [DatePipe, ReactiveFormsModule, RouterLink, SiteHeaderComponent],
  templateUrl: './stats.html',
  styleUrl: './stats.css',
})
export class StatsComponent {
  private readonly analytics = inject(AnalyticsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);
  private readonly reloads = new Subject<void>();
  readonly filters = this.fb.nonNullable.group({ range: 'this', week: '' });
  readonly loading = signal(false);
  readonly error = signal('');
  readonly summary = signal<AnalyticsSummary | null>(null);
  readonly selectingWeek = signal(false);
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
  readonly topDay = computed(() =>
    this.days().reduce((best, day) => (day.minutes > best.minutes ? day : best)),
  );

  constructor() {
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
        const selected = parseWeek(values.week);
        if (!selected) {
          this.selectingWeek.set(true);
          this.summary.set(null);
          this.reload();
          return;
        }
        this.start.set(selected);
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
  color(index: number): string {
    return ['coding', 'homework', 'reading', 'custom'][index % 4]!;
  }
  offset(index: number, categories: AnalyticsSummary['categories'], total: number): number {
    return (-categories.slice(0, index).reduce((sum, item) => sum + item.minutes, 0) / total) * 100;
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
function parseWeek(value: string): Date | null {
  const match = /^(\d{4})-W(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  if (year < 1000 || week < 1 || week > 53) return null;
  const start = weekStart(new Date(year, 0, 4));
  const result = addDays(start, (week - 1) * 7);
  const thursday = addDays(result, 3);
  return thursday.getFullYear() === year ? result : null;
}
