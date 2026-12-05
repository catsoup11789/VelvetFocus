import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';

export interface SessionRecord {
  id: string;
  taskName: string;
  category: string;
  durationMinutes: number;
  notes: string;
  completedAt: string;
  isManual: boolean;
}

export type SessionInput = Omit<SessionRecord, 'id' | 'isManual'>;
export type SessionSortField = 'completedAt' | 'taskName' | 'category' | 'durationMinutes';
export type SessionSortDirection = 'asc' | 'desc';
export interface SessionSort {
  field: SessionSortField;
  direction: SessionSortDirection;
}
export interface SessionPage {
  sessions: SessionRecord[];
  total: number;
  totalMinutes: number;
  page: number;
  limit: number;
  categories: string[];
}
export interface SessionFilters {
  q: string;
  category: string;
  from: string;
  to: string;
  page: number;
  sort?: SessionSort;
}

@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly http = inject(HttpClient);

  list(filters: SessionFilters): Observable<SessionPage> {
    let params = new HttpParams().set('page', filters.page).set('limit', 8);
    if (filters.sort) {
      params = params.set('sortBy', filters.sort.field).set('sortDirection', filters.sort.direction);
    }
    for (const key of ['q', 'category', 'from', 'to'] as const) {
      if (filters[key]) params = params.set(key, filters[key]);
    }
    return this.http.get<SessionPage>('/api/sessions', { params });
  }

  create(session: SessionInput): Observable<{ session: SessionRecord }> {
    return this.http.post<{ session: SessionRecord }>('/api/sessions', {
      ...session,
      isManual: true,
    });
  }

  createCompleted(
    session: SessionInput,
    completionId: string,
  ): Observable<{ session: SessionRecord }> {
    return this.http.post<{ session: SessionRecord }>('/api/sessions', {
      ...session,
      isManual: false,
      completionId,
    });
  }

  update(id: string, session: SessionInput): Observable<{ session: SessionRecord }> {
    return this.http.patch<{ session: SessionRecord }>(
      `/api/sessions/${encodeURIComponent(id)}`,
      session,
    );
  }

  delete(id: string): Observable<void> {
    return this.http.delete<void>(`/api/sessions/${encodeURIComponent(id)}`);
  }
}
