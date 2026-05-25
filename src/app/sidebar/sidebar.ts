import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';

@Component({
  selector: 'app-sidebar',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './sidebar.html',
  styleUrl: './sidebar.scss',
})
export class Sidebar {
  private readonly router = inject(Router);
  @Input() mobileOpen = false;
  @Output() readonly dismissRequested = new EventEmitter<void>();
  @Output() readonly navigateItem = new EventEmitter<void>();

  protected requestClose(): void {
    this.dismissRequested.emit();
  }

  protected handleNavigation(): void {
    this.navigateItem.emit();
  }

  protected logout(): void {
    localStorage.clear();
    this.navigateItem.emit();
    void this.router.navigate(['/auth']);
  }
}
