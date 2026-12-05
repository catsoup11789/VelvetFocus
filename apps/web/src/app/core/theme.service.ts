import { Injectable } from '@angular/core';
import { THEMES, type Theme } from './theme';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  apply(theme: Theme | undefined): void {
    document.documentElement.dataset['theme'] =
      THEMES.some((option) => option.value === theme) ? theme : 'dark';
  }
}
