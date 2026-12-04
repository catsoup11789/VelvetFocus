import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import axe from 'axe-core';
import { AuthService } from '../core/auth/auth.service';
import { AuthComponent } from './auth.component';

describe('AuthComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AuthComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: {} },
      ],
    }).compileComponents();
  });

  it('has no axe WCAG A/AA violations on the login screen', async () => {
    const fixture = TestBed.createComponent(AuthComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const results = await axe.run(fixture.nativeElement, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
      },
    });

    expect(results.violations).toEqual([]);
  });
});
