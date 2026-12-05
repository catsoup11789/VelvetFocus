import { DatePipe } from '@angular/common';
import { ChangeDetectorRef, Component, DestroyRef, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { debounceTime, finalize, forkJoin, Subject, switchMap, catchError, of, tap } from 'rxjs';
import { apiErrorMessage } from '../core/api-error-message';
import { AuthService } from '../core/auth/auth.service';
import {
  SessionService,
  type SessionInput,
  type SessionPage,
  type SessionRecord,
  type SessionSort,
  type SessionSortField,
} from '../core/sessions/session.service';
import { SelectComponent } from '../shared/select.component';
import { DateTimeComponent, parseDate } from '../shared/date-time.component';
import { ConfirmationService } from '../shared/confirmation.service';
import { ToastService } from '../shared/toast.service';

@Component({
  selector: 'app-history',
  imports: [DatePipe, ReactiveFormsModule, SelectComponent, DateTimeComponent],
  templateUrl: './history.html',
  styleUrls: ['./history.css', './history-filters.css'],
})
export class HistoryComponent {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly sessions = inject(SessionService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly confirmations = inject(ConfirmationService);
  private readonly toast = inject(ToastService);
  private readonly reloads = new Subject<void>();
  private filterVersion = 0;
  readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('editor');
  readonly dateTime = viewChild(DateTimeComponent);
  private opener: HTMLElement | null = null;
  readonly page = signal<SessionPage | null>(null);
  readonly categories = signal<string[]>([]);
  readonly categoryOptions = computed(() => {
    const categories = this.categories();
    const current = this.editing()?.category;
    return ['General', ...categories.filter((category) => category !== 'General'),
      ...(current && current !== 'General' && !categories.includes(current) ? [current] : [])]
      .map((value) => ({ value, label: value }));
  });
  readonly filterCategories = computed(() => [
    { value: '', label: 'All categories' },
    ...this.categoryOptions().filter((option) => option.value === 'General' || this.categories().includes(option.value)),
  ]);
  readonly rangeOptions = [
    { value: 'all', label: 'All dates' }, { value: 'week', label: 'This week' },
    { value: 'last-week', label: 'Last week' }, { value: 'custom', label: 'Choose dates' },
  ];
  readonly sortOptions: (SessionSort & { value: string; label: string })[] = [
    { field: 'completedAt', direction: 'desc', value: 'completedAt:desc', label: 'Date: newest first' },
    { field: 'completedAt', direction: 'asc', value: 'completedAt:asc', label: 'Date: oldest first' },
    { field: 'taskName', direction: 'asc', value: 'taskName:asc', label: 'Task name: A–Z' },
    { field: 'taskName', direction: 'desc', value: 'taskName:desc', label: 'Task name: Z–A' },
    { field: 'category', direction: 'asc', value: 'category:asc', label: 'Category: A–Z' },
    { field: 'category', direction: 'desc', value: 'category:desc', label: 'Category: Z–A' },
    { field: 'durationMinutes', direction: 'asc', value: 'durationMinutes:asc', label: 'Duration: shortest first' },
    { field: 'durationMinutes', direction: 'desc', value: 'durationMinutes:desc', label: 'Duration: longest first' },
  ];
  readonly sort = signal<SessionSort>({ field: 'completedAt', direction: 'desc' });
  readonly loadedSort = signal<SessionSort>({ field: 'completedAt', direction: 'desc' });
  readonly sortControl = this.fb.nonNullable.control('completedAt:desc');
  readonly loading = signal(false);
  readonly mobileFiltersOpen = signal(false);
  readonly resultsStale = signal(false);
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
    const warn = (event: BeforeUnloadEvent) => {
      if (this.dialog()?.nativeElement.open && (this.form.dirty || this.saving())) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    this.destroyRef.onDestroy(() => window.removeEventListener('beforeunload', warn));
    this.reloads
      .pipe(
        switchMap(() => {
          this.loading.set(true);
          this.loadError.set('');
          const filterVersion = this.filterVersion;
          const values = this.filters.getRawValue();
          if (values.range === 'custom' &&
              ((values.from && !parseDate(values.from)) || (values.to && !parseDate(values.to)))) {
            this.loading.set(false);
            this.loadError.set('Enter valid dates, like Dec 4, 2026, to filter sessions.');
            return of(null);
          }
          if (values.range === 'custom' && values.from && values.to && values.from > values.to) {
            this.loading.set(false);
            this.loadError.set('The end date must be on or after the start date.');
            return of(null);
          }
          const dates = dateRange(values.range, values.from, values.to);
          const sort = this.sort();
          return forkJoin({
            profile: this.auth.getProfile(),
            page: this.sessions.list({
              q: values.q.trim(),
              category: values.category,
              from: dates.from,
              to: dates.to,
              page: this.pageNumber(),
              sort,
            }),
            filterVersion: of(filterVersion),
            sort: of(sort),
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
        this.loadedSort.set(result.sort);
        this.resultsStale.set(result.filterVersion !== this.filterVersion);
      });
    this.filters.valueChanges
      .pipe(tap(() => {
        this.filterVersion++;
        this.resultsStale.set(true);
      }), debounceTime(300), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.pageNumber.set(1);
        this.reload();
      });
    this.sortControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      const option = this.sortOptions.find((item) => item.value === value);
      if (option) this.setSort({ field: option.field, direction: option.direction });
    });
    this.reload();
  }

  sortBy(field: SessionSortField): void {
    const current = this.sort();
    const direction = current.field === field
      ? (current.direction === 'asc' ? 'desc' : 'asc')
      : (field === 'completedAt' ? 'desc' : 'asc');
    this.setSort({ field, direction });
  }
  sortOrder(field: SessionSortField): 'ascending' | 'descending' | null {
    const sort = this.loadedSort();
    return sort.field === field ? (sort.direction === 'asc' ? 'ascending' : 'descending') : null;
  }
  private setSort(sort: SessionSort): void {
    if (sort.field === this.sort().field && sort.direction === this.sort().direction) return;
    this.sort.set(sort);
    this.sortControl.setValue(`${sort.field}:${sort.direction}`, { emitEvent: false });
    this.filterVersion++;
    this.resultsStale.set(true);
    this.pageNumber.set(1);
    this.reload();
  }
  reload(): void {
    this.reloads.next();
  }
  validFilterDate(value: string): boolean {
    return !!parseDate(value);
  }
  changePage(page: number): void {
    if (this.loading() || page === this.pageNumber() || page < 1 || page > this.totalPages()) return;
    this.pageNumber.set(page);
    this.reload();
  }
  hasFilters(): boolean {
    const values = this.filters.getRawValue();
    return !!(values.q.trim() || values.category || values.range !== 'all');
  }
  clearFilters(): void {
    this.filters.reset({ q: '', category: '', range: 'all', from: '', to: '' });
    document.getElementById('history-search')?.focus();
  }
  totalPages(): number {
    const page = this.page();
    return page ? Math.max(1, Math.ceil(page.total / page.limit)) : 1;
  }
  typeofPage(value: number | 'start-gap' | 'end-gap'): value is number {
    return typeof value === 'number';
  }
  pageLinks(): (number | 'start-gap' | 'end-gap')[] {
    const total = this.totalPages();
    const current = this.page()?.page ?? 1;
    const pages = [...new Set([1, total, current - 1, current, current + 1])]
      .filter((page) => page >= 1 && page <= total)
      .sort((a, b) => a - b);
    const links: (number | 'start-gap' | 'end-gap')[] = [];
    for (const page of pages) {
      const previous = links.at(-1);
      if (typeof previous === 'number' && page - previous === 2) links.push(previous + 1);
      else if (typeof previous === 'number' && page - previous > 2)
        links.push(previous === 1 ? 'start-gap' : 'end-gap');
      links.push(page);
    }
    return links;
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
    this.changeDetector.detectChanges();
    this.dialog()?.nativeElement.showModal();
  }

  closeEditor(): void {
    this.dialog()?.nativeElement.close();
  }
  onDialogCancel(event: Event): void {
    if (this.saving()) event.preventDefault();
  }
  onDialogKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    const dialog = this.dialog()?.nativeElement;
    if (!dialog) return;
    const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), a[href]:not([tabindex="-1"])',
    )).filter((control) => control.getClientRects().length > 0);
    const first = controls[0];
    const last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first && last) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last && first) {
      event.preventDefault();
      first.focus();
    }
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
      const fields = [
        ['taskName', 'history-task'],
        ['category', 'history-session-category'],
        ['durationMinutes', 'history-duration'],
        ['completedAt', 'history-date'],
        ['notes', 'history-notes'],
      ] as const;
      const invalid = fields.find(([name]) => this.form.controls[name].invalid);
      if (invalid) {
        if (invalid[0] === 'completedAt') this.dateTime()?.focusInvalid();
        else document.getElementById(invalid[1])?.focus();
      }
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
          this.status.set('');
          this.toast.show(current ? 'Session updated.' : 'Session added.', 'Your session has been saved.');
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

  async remove(session: SessionRecord): Promise<void> {
    const confirmed = await this.confirmations.confirm({
      title: 'Delete session?',
      message: `“${session.taskName}” will be permanently removed.`,
      confirmLabel: 'Delete session',
    });
    if (!confirmed || this.destroyRef.destroyed) return;
    this.actionError.set('');
    this.status.set('Deleting session…');
    this.sessions
      .delete(session.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.status.set('');
          this.toast.show('Session deleted.', 'The session was removed from your history.');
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
  const date = parseDate(value)!;
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + 1);
  return date.toISOString();
}
function dateRange(range: string, from: string, to: string): { from: string; to: string } {
  if (range === 'custom') {
    const start = from ? parseDate(from) : null;
    start?.setHours(0, 0, 0, 0);
    return {
      from: start ? start.toISOString() : '',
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
