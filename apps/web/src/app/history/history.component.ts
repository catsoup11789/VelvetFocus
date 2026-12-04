import { DatePipe } from '@angular/common';
import { Component, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { debounceTime, finalize, forkJoin, Subject, switchMap, catchError, of } from 'rxjs';
import { apiErrorMessage } from '../core/api-error-message';
import { AuthService } from '../core/auth/auth.service';
import {
  SessionService,
  type SessionInput,
  type SessionPage,
  type SessionRecord,
} from '../core/sessions/session.service';
import { SiteHeaderComponent } from '../shared/site-header.component';

@Component({
  selector: 'app-history',
  imports: [DatePipe, ReactiveFormsModule, SiteHeaderComponent],
  templateUrl: './history.html',
  styleUrl: './history.css',
})
export class HistoryComponent {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly sessions = inject(SessionService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly reloads = new Subject<void>();
  readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('editor');
  private opener: HTMLElement | null = null;
  readonly page = signal<SessionPage | null>(null);
  readonly categories = signal<string[]>([]);
  readonly loading = signal(false);
  readonly loadError = signal('');
  readonly actionError = signal('');
  readonly status = signal('');
  readonly saving = signal(false);
  readonly submitted = signal(false);
  readonly editing = signal<SessionRecord | null>(null);
  readonly pageNumber = signal(1);
  readonly filters = this.fb.nonNullable.group({
    q: '',
    category: '',
    range: 'all',
    from: '',
    to: '',
  });
  readonly form = this.fb.nonNullable.group({
    taskName: ['', [Validators.required, Validators.maxLength(100)]],
    category: ['General', [Validators.required, Validators.maxLength(30)]],
    durationMinutes: [
      25,
      [Validators.required, Validators.min(1), Validators.max(240), Validators.pattern(/^\d+$/)],
    ],
    completedAt: ['', Validators.required],
    notes: ['', Validators.maxLength(500)],
  });

  constructor() {
    this.reloads
      .pipe(
        switchMap(() => {
          this.loading.set(true);
          this.loadError.set('');
          const values = this.filters.getRawValue();
          if (values.range === 'custom' && values.from && values.to && values.from > values.to) {
            this.loading.set(false);
            this.loadError.set('The end date must be on or after the start date.');
            return of(null);
          }
          const dates = dateRange(values.range, values.from, values.to);
          return forkJoin({
            profile: this.auth.getProfile(),
            page: this.sessions.list({
              q: values.q.trim(),
              category: values.category,
              from: dates.from,
              to: dates.to,
              page: this.pageNumber(),
            }),
          }).pipe(
            catchError((error: unknown) => {
              this.loadError.set(
                apiErrorMessage(error, 'We couldn’t load your sessions. Try again.'),
              );
              return of(null);
            }),
            finalize(() => this.loading.set(false)),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => {
        if (!result) return;
        this.categories.set([
          ...new Set([...result.profile.user.categories, ...result.page.categories]),
        ]);
        if (result.page.total > 0 && result.page.sessions.length === 0 && this.pageNumber() > 1) {
          this.pageNumber.set(Math.ceil(result.page.total / result.page.limit));
          this.reload();
          return;
        }
        this.page.set(result.page);
      });
    this.filters.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.pageNumber.set(1);
        this.reload();
      });
    this.reload();
  }

  reload(): void {
    this.reloads.next();
  }
  changePage(page: number): void {
    this.pageNumber.set(page);
    this.reload();
  }
  hasFilters(): boolean {
    const values = this.filters.getRawValue();
    return !!(values.q.trim() || values.category || values.range !== 'all');
  }
  clearFilters(): void {
    this.filters.reset({ q: '', category: '', range: 'all', from: '', to: '' });
  }
  totalPages(): number {
    const page = this.page();
    return page ? Math.max(1, Math.ceil(page.total / page.limit)) : 1;
  }
  duration(minutes: number): string {
    const hours = Math.floor(minutes / 60);
    return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
  }

  tagClass(category: string): string {
    const name = category.toLowerCase();
    return `history-tag history-tag--${['coding', 'homework', 'reading'].includes(name) ? name : 'custom'}`;
  }

  openEditor(session?: SessionRecord, event?: Event): void {
    this.opener = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    this.editing.set(session ?? null);
    this.actionError.set('');
    this.submitted.set(false);
    const date = session ? new Date(session.completedAt) : new Date();
    this.form.reset({
      taskName: session?.taskName ?? '',
      category: session?.category ?? this.categories()[0] ?? 'General',
      durationMinutes: session?.durationMinutes ?? 25,
      completedAt: localDateTime(date),
      notes: session?.notes ?? '',
    });
    this.dialog()?.nativeElement.showModal();
  }

  closeEditor(): void {
    this.dialog()?.nativeElement.close();
  }
  onDialogCancel(event: Event): void {
    if (this.saving()) event.preventDefault();
  }
  onDialogClose(): void {
    this.opener?.focus();
  }
  fieldError(field: keyof SessionInput): boolean {
    const control = this.form.controls[field];
    return control.invalid && (control.touched || this.submitted());
  }

  save(): void {
    if (this.saving()) return;
    this.submitted.set(true);
    this.actionError.set('');
    const values = this.form.getRawValue();
    if (!values.taskName.trim()) this.form.controls.taskName.setErrors({ required: true });
    if (!values.category.trim()) this.form.controls.category.setErrors({ required: true });
    const date = new Date(values.completedAt);
    if (Number.isNaN(date.getTime())) this.form.controls.completedAt.setErrors({ invalid: true });
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const current = this.editing();
    const input: SessionInput = {
      ...values,
      taskName: values.taskName.trim(),
      category: values.category.trim(),
      notes: values.notes.trim(),
      completedAt:
        current && values.completedAt === localDateTime(new Date(current.completedAt))
          ? current.completedAt
          : date.toISOString(),
    };
    this.saving.set(true);
    this.status.set('Saving session…');
    const request = current ? this.sessions.update(current.id, input) : this.sessions.create(input);
    request
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.saving.set(false)),
      )
      .subscribe({
        next: () => {
          this.closeEditor();
          this.status.set(current ? 'Session updated.' : 'Session added.');
          this.pageNumber.set(1);
          this.reload();
        },
        error: (error: unknown) => {
          this.status.set('');
          this.actionError.set(
            apiErrorMessage(error, 'The session could not be saved. Try again.'),
          );
        },
      });
  }

  remove(session: SessionRecord): void {
    if (!window.confirm(`Delete “${session.taskName}”? This permanently removes the session.`))
      return;
    this.actionError.set('');
    this.status.set('Deleting session…');
    this.sessions
      .delete(session.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.status.set('Session deleted.');
          [...document.querySelectorAll<HTMLButtonElement>('.history-add')]
            .find((button) => button.getClientRects().length > 0)
            ?.focus();
          this.reload();
        },
        error: (error: unknown) => {
          this.status.set('');
          this.actionError.set(
            apiErrorMessage(error, 'The session could not be deleted. Try again.'),
          );
        },
      });
  }
}

function localDateTime(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}
function nextDay(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  date.setDate(date.getDate() + 1);
  return date.toISOString();
}
function dateRange(range: string, from: string, to: string): { from: string; to: string } {
  if (range === 'custom') {
    return {
      from: from ? new Date(`${from}T00:00:00`).toISOString() : '',
      to: to ? nextDay(to) : '',
    };
  }
  if (range !== 'week' && range !== 'last-week') return { from: '', to: '' };
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - (range === 'last-week' ? 7 : 0));
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return { from: start.toISOString(), to: end.toISOString() };
}
