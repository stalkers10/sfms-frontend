import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { CommandHeaderComponent } from '../command-header/command-header';
import { ApiService } from '../services/api';
import { SystemSettingsService } from '../services/system-settings';

type AlertRecord = {
  level: string;
  message: string;
  timestamp?: string;
};

type SystemStatus = {
  networkLabel: string;
  operationsLabel: string;
  lastSyncAt: string | null;
  summary: string;
};

const DEFAULT_STATUS: SystemStatus = {
  networkLabel: 'Waiting for readings',
  operationsLabel: 'Ready to start',
  lastSyncAt: null,
  summary: 'Waiting for live field readings.'
};

@Component({
  selector: 'app-alerts',
  standalone: true,
  imports: [CommonModule, RouterModule, CommandHeaderComponent],
  templateUrl: './alerts.html',
  styleUrl: './alerts.scss'
})
export class AlertsPage implements OnInit, OnDestroy {
  readonly alerts = signal<AlertRecord[]>([]);
  readonly searchQuery = signal('');
  readonly systemStatus = signal<SystemStatus>(DEFAULT_STATUS);
  private interval: ReturnType<typeof setInterval> | null = null;

  constructor(
    private api: ApiService,
    private route: ActivatedRoute,
    private router: Router,
    private systemSettings: SystemSettingsService
  ) {}

  ngOnInit() {
    this.searchQuery.set(this.route.snapshot.queryParamMap.get('q') ?? '');
    this.systemSettings.loadSettings().subscribe({
      next: () => {
        this.fetchData();
        this.startRefreshLoop();
      },
      error: () => {
        this.fetchData();
        this.startRefreshLoop();
      }
    });
  }

  ngOnDestroy() {
    if (this.interval) {
      clearInterval(this.interval);
    }
  }

  fetchData() {
    this.api.getAlerts().subscribe({
      next: (response) => {
        this.alerts.set(response.alerts ?? []);
      }
    });

    this.api.getSystemStatus().subscribe({
      next: (response) => {
        this.systemStatus.set({ ...DEFAULT_STATUS, ...(response.status ?? {}) });
      }
    });
  }

  setSearchQuery(value: string) {
    this.searchQuery.set(value ?? '');
  }

  clearSearch() {
    this.searchQuery.set('');
  }

  goBack() {
    void this.router.navigate(['/dashboard']);
  }

  getVisibleAlerts(): AlertRecord[] {
    const query = this.searchQuery().trim().toLowerCase();
    if (!query) {
      return this.alerts();
    }

    return this.alerts().filter((alert) =>
      `${alert.level} ${alert.message} ${alert.timestamp ?? ''}`.toLowerCase().includes(query)
    );
  }

  getSeverityCount(level: string): number {
    return this.alerts().filter((alert) => alert.level === level).length;
  }

  formatTimestamp(timestamp?: string): string {
    if (!timestamp) {
      return 'Awaiting sync';
    }

    const parsed = new Date(timestamp);
    if (Number.isNaN(parsed.getTime())) {
      return timestamp;
    }

    return parsed.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  private startRefreshLoop(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }

    const refreshInterval = this.systemSettings.getRefreshIntervalMs();
    if (refreshInterval > 0) {
      this.interval = setInterval(() => this.fetchData(), refreshInterval);
    }
  }
}
