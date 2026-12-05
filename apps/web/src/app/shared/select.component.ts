import { Component, ElementRef, HostListener, forwardRef, inject, input, signal } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { safeAreaInsets } from './safe-area';

export interface SelectOption {
  value: string;
  label: string;
}

@Component({
  selector: 'app-select',
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => SelectComponent), multi: true }],
  styleUrl: './select.css',
  template: `
    <button
      type="button" class="select-trigger" role="combobox"
      [id]="controlId()" [disabled]="disabled() || locked()" [attr.aria-expanded]="open()"
      aria-haspopup="listbox" [attr.aria-controls]="open() ? controlId() + '-options' : null"
      [attr.aria-activedescendant]="open() && active() >= 0 ? optionId(active()) : null"
      [attr.aria-required]="required() ? 'true' : null"
      [attr.aria-invalid]="invalid()" [attr.aria-describedby]="describedBy()"
      (click)="toggle()" (keydown)="onKeydown($event)" (blur)="onTouched()">
      <span>{{ selectedLabel() }}</span>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5" /></svg>
    </button>
    @if (open()) {
      <div class="select-menu" role="listbox" [id]="controlId() + '-options'"
        [style.top.px]="menuTop()" [style.left.px]="menuLeft()" [style.width.px]="menuWidth()"
        [style.max-height.px]="menuHeight()" [attr.aria-label]="label()">
        @for (option of options(); track option.value; let i = $index) {
          <div role="option" class="select-option" [id]="optionId(i)"
            [class.select-option--active]="active() === i"
            [attr.aria-selected]="option.value === value()"
            (pointermove)="active.set(i)" (click)="choose(i)">
            <span>{{ option.label }}</span>
            @if (option.value === value()) { <span aria-hidden="true">✓</span> }
          </div>
        }
      </div>
    }
  `,
})
export class SelectComponent implements ControlValueAccessor {
  readonly controlId = input.required<string>();
  readonly label = input.required<string>();
  readonly options = input.required<readonly SelectOption[]>();
  readonly locked = input(false);
  readonly required = input(false);
  readonly invalid = input<boolean | null>(null);
  readonly describedBy = input<string | null>(null);
  readonly value = signal('');
  readonly disabled = signal(false);
  readonly open = signal(false);
  readonly active = signal(-1);
  readonly menuTop = signal(0);
  readonly menuLeft = signal(0);
  readonly menuWidth = signal(0);
  readonly menuHeight = signal(0);
  private readonly element: ElementRef<HTMLElement> = inject(ElementRef);
  private change: (value: string) => void = () => {};
  onTouched: () => void = () => {};
  private typed = '';
  private typedAt = 0;
  private openedScrollX = 0;
  private openedScrollY = 0;

  writeValue(value: string | null): void { this.value.set(value ?? ''); }
  registerOnChange(fn: (value: string) => void): void { this.change = fn; }
  registerOnTouched(fn: () => void): void { this.onTouched = fn; }
  setDisabledState(disabled: boolean): void { this.disabled.set(disabled); if (disabled) this.open.set(false); }
  selectedLabel(): string { return this.options().find((option) => option.value === this.value())?.label ?? ''; }
  optionId(index: number): string { return `${this.controlId()}-option-${index}`; }

  toggle(): void {
    if (this.open()) this.open.set(false);
    else this.show();
  }
  private show(): void {
    if (this.disabled() || this.locked() || !this.options().length) return;
    this.position();
    this.openedScrollX = window.scrollX;
    this.openedScrollY = window.scrollY;
    this.active.set(Math.max(0, this.options().findIndex((option) => option.value === this.value())));
    this.open.set(true);
    this.scrollActive();
  }
  choose(index: number): void {
    const option = this.options()[index];
    if (!option) return;
    this.value.set(option.value);
    this.change(option.value);
    this.onTouched();
    this.open.set(false);
    this.element.nativeElement.querySelector<HTMLButtonElement>('.select-trigger')?.focus();
  }
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.open()) {
      event.preventDefault();
      event.stopPropagation();
      this.open.set(false);
      return;
    }
    if (event.key === 'Tab') { this.open.set(false); return; }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (this.open()) this.choose(this.active()); else this.show();
      return;
    }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      if (!this.open()) this.show();
      else {
        const last = this.options().length - 1;
        this.active.set(event.key === 'Home' ? 0 : event.key === 'End' ? last :
          Math.max(0, Math.min(last, this.active() + (event.key === 'ArrowDown' ? 1 : -1))));
        this.scrollActive();
      }
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (!this.open()) this.show();
      const now = Date.now();
      this.typed = now - this.typedAt > 700 ? event.key : this.typed + event.key;
      this.typedAt = now;
      const index = this.options().findIndex((option) => option.label.toLocaleLowerCase().startsWith(this.typed.toLocaleLowerCase()));
      if (index >= 0) { this.active.set(index); this.scrollActive(); }
    }
  }
  @HostListener('document:pointerdown', ['$event'])
  outside(event: PointerEvent): void {
    if (!this.element.nativeElement.contains(event.target as Node)) this.open.set(false);
  }
  @HostListener('window:resize')
  closeOnViewportChange(): void { this.open.set(false); }
  @HostListener('document:scroll')
  closeOnScroll(): void {
    if (window.scrollX !== this.openedScrollX || window.scrollY !== this.openedScrollY) this.open.set(false);
  }

  private position(): void {
    const rect = this.element.nativeElement.querySelector('button')!.getBoundingClientRect();
    const safe = safeAreaInsets();
    const below = window.innerHeight - safe.bottom - rect.bottom - 8;
    const above = rect.top - safe.top - 8;
    const height = Math.max(0, Math.min(256, Math.max(below, above)));
    this.menuHeight.set(height);
    this.menuTop.set(below >= Math.min(256, above) ? rect.bottom + 4 : Math.max(safe.top + 4, rect.top - height - 4));
    this.menuLeft.set(rect.left);
    this.menuWidth.set(rect.width);
  }
  private scrollActive(): void {
    requestAnimationFrame(() => {
      const option = document.getElementById(this.optionId(this.active()));
      const menu = option?.parentElement;
      if (!option || !menu) return;
      if (option.offsetTop < menu.scrollTop) menu.scrollTop = option.offsetTop;
      else if (option.offsetTop + option.offsetHeight > menu.scrollTop + menu.clientHeight) {
        menu.scrollTop = option.offsetTop + option.offsetHeight - menu.clientHeight;
      }
    });
  }
}
