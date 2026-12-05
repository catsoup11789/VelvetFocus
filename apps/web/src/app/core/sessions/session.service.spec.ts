import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SessionService } from './session.service';

describe('SessionService', () => {
  let service: SessionService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(SessionService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('sends filters and pagination to the session API', () => {
    service
      .list({ q: 'review', category: 'Coding', from: '2026-03-01T00:00:00.000Z', to: '', page: 2,
        sort: { field: 'durationMinutes', direction: 'asc' } })
      .subscribe();
    const request = http.expectOne((req) => req.url === '/api/sessions');
    expect(request.request.params.get('q')).toBe('review');
    expect(request.request.params.get('category')).toBe('Coding');
    expect(request.request.params.get('page')).toBe('2');
    expect(request.request.params.get('sortBy')).toBe('durationMinutes');
    expect(request.request.params.get('sortDirection')).toBe('asc');
    expect(request.request.params.has('to')).toBe(false);
    request.flush({ sessions: [], total: 0, totalMinutes: 0, page: 2, limit: 8, categories: [] });
  });

  it('creates a manual session', () => {
    const input = {
      taskName: 'Read',
      category: 'Reading',
      durationMinutes: 30,
      notes: '',
      completedAt: '2026-03-01T12:00:00.000Z',
    };
    service.create(input).subscribe();
    const request = http.expectOne('/api/sessions');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ ...input, isManual: true });
    request.flush({ session: { ...input, isManual: true, id: '1' } });
  });
});
