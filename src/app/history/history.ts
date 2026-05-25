import { CommonModule } from '@angular/common';
import { Component, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { forkJoin } from 'rxjs';
import { CommandHeaderComponent } from '../command-header/command-header';
import { ApiService } from '../services/api';
import { SystemSettingsService } from '../services/system-settings';

type HistoryPoint = {
  sensor: string;
  timestamp: string;
  value: number;
  unit: string;
};

type ReportWindow = {
  requestedStart: string | null;
  requestedEnd: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  sampleCount: number;
};

type SystemStatus = {
  networkLabel: string;
  operationsLabel: string;
  lastSyncAt: string | null;
  summary: string;
};

const EMPTY_WINDOW: ReportWindow = {
  requestedStart: null,
  requestedEnd: null,
  actualStart: null,
  actualEnd: null,
  sampleCount: 0
};

const DEFAULT_STATUS: SystemStatus = {
  networkLabel: 'Waiting for readings',
  operationsLabel: 'Ready to start',
  lastSyncAt: null,
  summary: 'Waiting for live field readings.'
};

@Component({
  selector: 'app-history-page',
  standalone: true,
  imports: [CommonModule, RouterModule, CommandHeaderComponent],
  templateUrl: './history.html',
  styleUrls: ['./history.scss']
})
export class HistoryPage implements OnInit {
  readonly entries = signal<HistoryPoint[]>([]);
  readonly reportWindow = signal<ReportWindow>(EMPTY_WINDOW);
  readonly systemStatus = signal<SystemStatus>(DEFAULT_STATUS);
  readonly searchQuery = signal('');
  readonly filterStart = signal(this.getCurrentWeekRange().start);
  readonly filterEnd = signal(this.getCurrentWeekRange().end);
  readonly selectedSensor = signal('All Metrics');
  readonly loading = signal(false);

  readonly sensorOptions = [
    'All Metrics',
    'Soil Moisture',
    'Air Temperature',
    'Soil pH',
    'Drone Diagnostics'
  ];

  constructor(
    private api: ApiService,
    private route: ActivatedRoute,
    private router: Router,
    private systemSettings: SystemSettingsService
  ) {}

  ngOnInit() {
    this.searchQuery.set(this.route.snapshot.queryParamMap.get('q') ?? '');
    this.filterStart.set(this.route.snapshot.queryParamMap.get('start') ?? this.filterStart());
    this.filterEnd.set(this.route.snapshot.queryParamMap.get('end') ?? this.filterEnd());
    this.systemSettings.loadSettings().subscribe({
      next: () => this.fetchHistory(),
      error: () => this.fetchHistory()
    });
  }

  setSearchQuery(value: string) {
    this.searchQuery.set(value ?? '');
  }

  setSelectedSensor(value: string) {
    this.selectedSensor.set(value);
    this.fetchHistory();
  }

  applyDateFilter(start: string, end: string) {
    if (start && end && start > end) {
      return;
    }

    this.filterStart.set(start);
    this.filterEnd.set(end);
    this.fetchHistory();
  }

  resetDateFilter() {
    const currentWeek = this.getCurrentWeekRange();
    this.filterStart.set(currentWeek.start);
    this.filterEnd.set(currentWeek.end);
    this.fetchHistory();
  }

  goBack() {
    void this.router.navigate(['/analytics'], {
      queryParams: {
        q: this.searchQuery() || null,
        start: this.filterStart(),
        end: this.filterEnd()
      }
    });
  }

  getVisibleEntries(): HistoryPoint[] {
    const query = this.searchQuery().trim().toLowerCase();
    if (!query) {
      return this.entries();
    }

    return this.entries().filter((entry) =>
      `${entry.sensor} ${entry.timestamp} ${entry.value} ${entry.unit}`.toLowerCase().includes(query)
    );
  }

  getSensorCount(sensor: string): number {
    return this.entries().filter((entry) => entry.sensor === sensor).length;
  }

  getWindowLabel(): string {
    const start = this.reportWindow().actualStart || this.filterStart();
    const end = this.reportWindow().actualEnd || this.filterEnd();
    return `${this.formatDateValue(start)} - ${this.formatDateValue(end)}`;
  }

  getEntryReading(entry: HistoryPoint): string {
    const digits = entry.sensor === 'Soil pH' ? 2 : 1;
    return `${entry.value.toFixed(digits)} ${entry.unit}`.trim();
  }

  getEntryStatusLabel(entry: HistoryPoint): string {
    if (entry.sensor === 'Soil Moisture') {
      if (entry.value < this.systemSettings.getMoistureMinimum()) return 'Irrigate';
      if (entry.value > 70) return 'High';
      return 'Nominal';
    }

    if (entry.sensor === 'Air Temperature') {
      if (entry.value > this.systemSettings.getMaxAirTemperature()) return 'Hot';
      if (entry.value < 20) return 'Cool';
      return 'Nominal';
    }

    if (entry.sensor === 'Soil pH') {
      if (entry.value < this.systemSettings.getSoilPhMin() || entry.value > this.systemSettings.getSoilPhMax()) return 'Shifted';
      return 'Nominal';
    }

    if (entry.sensor === 'Drone Diagnostics') {
      if (entry.value < 25) return 'Recharge';
      return 'Nominal';
    }

    return 'Nominal';
  }

  getEntryStatusClass(entry: HistoryPoint): 'warning' | 'critical' | 'optimal' {
    const label = this.getEntryStatusLabel(entry);
    if (label === 'Irrigate' || label === 'Cool' || label === 'Shifted' || label === 'Recharge') return 'warning';
    if (label === 'High' || label === 'Hot') return 'critical';
    return 'optimal';
  }

  formatTimestamp(timestamp: string): string {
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

  private fetchHistory() {
    this.loading.set(true);
    const selectedSensor = this.selectedSensor() === 'All Metrics' ? null : this.selectedSensor();

    forkJoin({
      history: this.api.getHistory(300, selectedSensor, this.filterStart(), this.filterEnd()),
      status: this.api.getSystemStatus()
    }).subscribe({
      next: ({ history, status }) => {
        this.entries.set(
          (history.history ?? [])
            .map((entry: HistoryPoint) => ({
              sensor: entry.sensor,
              timestamp: entry.timestamp,
              value: Number(entry.value),
              unit: entry.unit
            }))
            .filter((entry: HistoryPoint) => Number.isFinite(entry.value))
        );
        this.reportWindow.set({ ...EMPTY_WINDOW, ...(history.window ?? {}) });
        this.systemStatus.set({ ...DEFAULT_STATUS, ...(status.status ?? {}) });
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
      }
    });
  }

  private getCurrentWeekRange(): { start: string; end: string } {
    const today = new Date();
    const currentDay = today.getDay();
    const offsetToMonday = currentDay === 0 ? -6 : 1 - currentDay;
    const start = new Date(today);
    start.setDate(today.getDate() + offsetToMonday);

    return {
      start: this.toDateInputValue(start),
      end: this.toDateInputValue(today)
    };
  }

  private toDateInputValue(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  private formatDateValue(dateValue: string | null): string {
    if (!dateValue) {
      return 'Any date';
    }

    const parsed = new Date(`${dateValue}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) {
      return dateValue;
    }

    return parsed.toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  }
}
