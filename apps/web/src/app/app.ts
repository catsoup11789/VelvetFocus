import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { FocusTimerService } from './core/focus/focus-timer.service';

@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  private readonly focusTimer = inject(FocusTimerService);
}
