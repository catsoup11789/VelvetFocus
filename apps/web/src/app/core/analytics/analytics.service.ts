import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';

export interface AnalyticsSummary {
  totalMinutes: number;
  sessionCount: number;
  daily: Array<{ date: string; minutes: number }>;
  categories: Array<{ name: string; minutes: number; count: number }>;
  streak: number;
  streakAsOf: string;
}

@Injectable({ providedIn: 'root' })
export class AnalyticsService {
  private readonly http = inject(HttpClient);

  summary(from: string, to: string, timezone: string) {
    const params = new HttpParams().set('from', from).set('to', to).set('timezone', timezone);
    return this.http.get<AnalyticsSummary>('/api/analytics/summary', { params });
  }
}
