import { CommonModule } from '@angular/common';
import { Component, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { forkJoin } from 'rxjs';
import { CommandHeaderComponent } from '../command-header/command-header';
import { ApiService } from '../services/api';
import { SystemSettingsService } from '../services/system-settings';

type ReportRow = {
  sensor: string;
  samples: number;
  average: number;
  min: number;
  max: number;
};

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

const EMPTY_WINDOW: ReportWindow = {
  requestedStart: null,
  requestedEnd: null,
  actualStart: null,
  actualEnd: null,
  sampleCount: 0
};

@Component({
  selector: 'app-analytics',
  standalone: true,
  imports: [CommonModule, RouterModule, CommandHeaderComponent],
  templateUrl: './analytics.html',
  styleUrls: ['./analytics.scss']
})
export class Analytics implements OnInit {
  readonly report = signal<ReportRow[]>([]);
  readonly recentEntries = signal<HistoryPoint[]>([]);
  readonly moistureHistory = signal<HistoryPoint[]>([]);
  readonly phHistory = signal<HistoryPoint[]>([]);
  readonly tempHistory = signal<HistoryPoint[]>([]);
  readonly droneHistory = signal<HistoryPoint[]>([]);
  readonly alertCount = signal(0);
  readonly searchQuery = signal('');
  readonly reportWindow = signal<ReportWindow>(EMPTY_WINDOW);
  readonly filterStart = signal(this.getCurrentWeekRange().start);
  readonly filterEnd = signal(this.getCurrentWeekRange().end);
  readonly draftStart = signal(this.getCurrentWeekRange().start);
  readonly draftEnd = signal(this.getCurrentWeekRange().end);
  readonly showDateFilter = signal(false);
  readonly loading = signal(false);
  readonly exportBusy = signal(false);
  readonly feedbackMessage = signal('');
  readonly feedbackTone = signal<'info' | 'success' | 'warning'>('info');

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
    this.draftStart.set(this.filterStart());
    this.draftEnd.set(this.filterEnd());
    this.systemSettings.loadSettings().subscribe({
      next: () => this.fetchAnalytics(),
      error: () => this.fetchAnalytics()
    });
  }

  setSearchQuery(query: string) {
    this.searchQuery.set(query ?? '');
  }

  toggleDateFilter() {
    this.showDateFilter.set(!this.showDateFilter());
  }

  applyDateFilter() {
    const start = this.draftStart();
    const end = this.draftEnd();

    if (start && end && start > end) {
      this.feedbackTone.set('warning');
      this.feedbackMessage.set('Choose a start date that comes before the end date.');
      return;
    }

    this.filterStart.set(start);
    this.filterEnd.set(end);
    this.feedbackTone.set('info');
    this.feedbackMessage.set('Refreshing the activity report for the selected dates...');
    this.fetchAnalytics();
  }

  resetDateFilter() {
    const currentWeek = this.getCurrentWeekRange();
    this.draftStart.set(currentWeek.start);
    this.draftEnd.set(currentWeek.end);
    this.filterStart.set(currentWeek.start);
    this.filterEnd.set(currentWeek.end);
    this.feedbackTone.set('info');
    this.feedbackMessage.set('Returned to the current week activity window.');
    this.fetchAnalytics();
  }

  exportWeeklyPdf() {
    if (this.exportBusy()) {
      return;
    }

    this.exportBusy.set(true);
    this.feedbackTone.set('info');
    this.feedbackMessage.set('Preparing the weekly PDF export...');

    this.api.downloadWeeklyReportPdf(this.filterStart(), this.filterEnd()).subscribe({
      next: (blob) => {
        const downloadUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        const fileName = `sfms-activity-report-${this.getDateRangeSlug()}.pdf`;

        anchor.href = downloadUrl;
        anchor.download = fileName;
        anchor.click();

        URL.revokeObjectURL(downloadUrl);
        this.exportBusy.set(false);
        this.feedbackTone.set('success');
        this.feedbackMessage.set('The weekly PDF report is ready.');
      },
      error: () => {
        this.exportBusy.set(false);
        this.feedbackTone.set('warning');
        this.feedbackMessage.set('The PDF export could not be prepared right now.');
      }
    });
  }

  viewAllHistory() {
    void this.router.navigate(['/history'], {
      queryParams: {
        start: this.filterStart(),
        end: this.filterEnd(),
        q: this.searchQuery() || null
      }
    });
  }

  getVisibleRecentEntries(): HistoryPoint[] {
    const query = this.searchQuery().trim().toLowerCase();
    if (!query) {
      return this.recentEntries();
    } 

    return this.recentEntries().filter((entry) =>
      `${entry.sensor} ${entry.timestamp} ${entry.value} ${entry.unit}`.toLowerCase().includes(query)
    );
  }

  getVisibleReport(): ReportRow[] {
    const query = this.searchQuery().trim().toLowerCase();
    if (!query) {
      return this.report();
    }

    return this.report().filter((row) =>
      `${row.sensor} ${row.samples} ${row.average} ${row.min} ${row.max}`.toLowerCase().includes(query)
    );
  }

  getStatValue(sensor: string, stat: keyof ReportRow): number | null {
    const found = this.report().find((row) => row.sensor === sensor);
    const value = found?.[stat];
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  formatValue(value: number | null, fractionDigits = 1): string {
    return value === null ? '--' : value.toFixed(fractionDigits);
  }

  getAvgTemp(): number | null {
    return this.getStatValue('Air Temperature', 'average');
  }

  getAvgMoisture(): number | null {
    return this.getStatValue('Soil Moisture', 'average');
  }

  getCropHealth(): number | null {
    const moisture = this.getAvgMoisture();
    const temperature = this.getAvgTemp();
    const ph = this.getStatValue('Soil pH', 'average');

    const scores = [
      this.scoreRange(moisture, this.systemSettings.getMoistureMinimum(), 70, 30),
      this.scoreRange(temperature, 20, this.systemSettings.getMaxAirTemperature(), 20),
      this.scoreRange(ph, this.systemSettings.getSoilPhMin(), this.systemSettings.getSoilPhMax(), 1.5)
    ].filter((score): score is number => score !== null);

    if (scores.length === 0) {
      return null;
    }

    return Math.round(scores.reduce((total, score) => total + score, 0) / scores.length);
  }

  getTemperatureProgress(): number {
    return this.normalizeToPercent(this.getAvgTemp(), 0, 50);
  }

  getMoistureProgress(): number {
    return this.normalizeToPercent(this.getAvgMoisture(), 0, 100);
  }

  getMoistureLabel(): string {
    const moisture = this.getAvgMoisture();
    if (moisture === null) return 'Waiting';
    if (moisture < this.systemSettings.getMoistureMinimum()) return 'Low';
    if (moisture > 70) return 'High';
    return 'Optimal';
  }

  getMoistureChipClass(): 'info' | 'warning' | 'critical' | 'optimal' {
    const moisture = this.getAvgMoisture();
    if (moisture === null) return 'info';
    if (moisture < this.systemSettings.getMoistureMinimum()) return 'warning';
    if (moisture > 70) return 'critical';
    return 'optimal';
  }

  getCropHealthLabel(): string {
    const health = this.getCropHealth();
    if (health === null) return 'Waiting';
    if (health >= 80) return 'Optimal';
    if (health >= 60) return 'Monitor';
    return 'Alert';
  }

  getCropHealthChipClass(): 'info' | 'warning' | 'critical' | 'optimal' {
    const health = this.getCropHealth();
    if (health === null) return 'info';
    if (health >= 80) return 'optimal';
    if (health >= 60) return 'warning';
    return 'critical';
  }

  getFilledHealthDots(): number {
    const health = this.getCropHealth();
    if (health === null) return 0;
    return Math.max(0, Math.min(10, Math.round(health / 10)));
  }

  getReportWindowLabel(): string {
    const start = this.reportWindow().actualStart || this.filterStart();
    const end = this.reportWindow().actualEnd || this.filterEnd();

    if (!start && !end) {
      return 'Activity report prepared from the available field readings.';
    }

    const startLabel = start ? this.formatDateValue(start) : 'the earliest saved day';
    const endLabel = end ? this.formatDateValue(end) : 'today';
    return `Activity report for ${startLabel} - ${endLabel}`;
  }

  getSelectedWindowLabel(): string {
    return `${this.formatDateValue(this.filterStart())} - ${this.formatDateValue(this.filterEnd())}`;
  }

  getTrendLabels(): string[] {
    const candidates = [this.moistureHistory(), this.phHistory(), this.tempHistory()].sort((left, right) => right.length - left.length);
    return candidates[0].map((entry) => this.formatDayLabel(entry.timestamp));
  }

  getMoistureTrendPath(): string {
    return this.buildTrendPath(this.moistureHistory().map((entry) => entry.value), 0, 100);
  }

  getPhTrendPath(): string {
    return this.buildTrendPath(this.phHistory().map((entry) => entry.value), 4, 10);
  }

  getTemperatureTrendPath(): string {
    return this.buildTrendPath(this.tempHistory().map((entry) => entry.value), 0, 50);
  }

  getTemperatureDeltaLabel(): string {
    const delta = this.getHistoryDelta(this.tempHistory());
    if (delta === null) return 'Awaiting trend';
    if (delta > 0) return `+${delta.toFixed(1)} deg C vs prior sample`;
    if (delta < 0) return `${delta.toFixed(1)} deg C vs prior sample`;
    return 'No change vs prior sample';
  }

  getMoistureDeltaLabel(): string {
    const delta = this.getHistoryDelta(this.moistureHistory());
    if (delta === null) return 'Awaiting trend';
    if (delta > 0) return `+${delta.toFixed(1)}% vs prior sample`;
    if (delta < 0) return `${delta.toFixed(1)}% vs prior sample`;
    return 'No change vs prior sample';
  }

  getMetricSamples(sensor: string): number {
    return this.getStatValue(sensor, 'samples') ?? 0;
  }

  getRowHealthLabel(row: ReportRow): string {
    if (row.sensor === 'Soil Moisture') {
      if (row.average < this.systemSettings.getMoistureMinimum()) return 'Low';
      if (row.average > 70) return 'High';
      return 'Stable';
    }

    if (row.sensor === 'Air Temperature') {
      if (row.average > this.systemSettings.getMaxAirTemperature()) return 'Hot';
      if (row.average < 20) return 'Cool';
      return 'Stable';
    }

    if (row.sensor === 'Soil pH') {
      return row.average < this.systemSettings.getSoilPhMin() || row.average > this.systemSettings.getSoilPhMax() ? 'Shifted' : 'Stable';
    }

    if (row.sensor === 'Drone Diagnostics') {
      return row.average < 25 ? 'Low' : 'Stable';
    }

    return 'Stable';
  }

  getRowHealthClass(row: ReportRow): 'warning' | 'critical' | 'optimal' {
    const label = this.getRowHealthLabel(row);
    if (label === 'Low' || label === 'Cool' || label === 'Shifted') return 'warning';
    if (label === 'High' || label === 'Hot') return 'critical';
    return 'optimal';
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

  getEntryTimestamp(entry: HistoryPoint): string {
    const parsed = new Date(entry.timestamp);
    if (Number.isNaN(parsed.getTime())) {
      return entry.timestamp;
    }

    return parsed.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  private fetchAnalytics() {
    this.loading.set(true);
    const start = this.filterStart();
    const end = this.filterEnd();

    forkJoin({
      report: this.api.getWeeklyReport(start, end),
      recent: this.api.getHistory(120, null, start, end),
      moisture: this.api.getSensorHistory('Soil Moisture', 28, start, end),
      ph: this.api.getSensorHistory('Soil pH', 28, start, end),
      temperature: this.api.getSensorHistory('Air Temperature', 28, start, end),
      drone: this.api.getSensorHistory('Drone Diagnostics', 28, start, end),
      alerts: this.api.getAlerts()
    }).subscribe({
      next: ({ report, recent, moisture, ph, temperature, drone, alerts }) => {
        const moistureHistory = this.mapHistory('Soil Moisture', moisture.history ?? []);
        const phHistory = this.mapHistory('Soil pH', ph.history ?? []);
        const tempHistory = this.mapHistory('Air Temperature', temperature.history ?? []);
        const droneHistory = this.mapHistory('Drone Diagnostics', drone.history ?? []);

        this.report.set(report.report ?? []);
        this.reportWindow.set({ ...EMPTY_WINDOW, ...(report.window ?? recent.window ?? {}) });
        this.moistureHistory.set(moistureHistory);
        this.phHistory.set(phHistory);
        this.tempHistory.set(tempHistory);
        this.droneHistory.set(droneHistory);
        this.alertCount.set(alerts.alerts?.length ?? 0);
        this.recentEntries.set(this.mapCombinedHistory(recent.history ?? []).slice(0, 8));
        this.loading.set(false);

        if (this.feedbackTone() === 'info') {
          this.feedbackMessage.set('Activity report updated.');
        }
      },
      error: () => {
        this.loading.set(false);
        this.feedbackTone.set('warning');
        this.feedbackMessage.set('The activity report could not be refreshed right now.');
      }
    });
  }

  private mapHistory(sensor: string, history: Array<{ timestamp: string; value: number; unit: string }>): HistoryPoint[] {
    return history
      .map((entry) => ({
        sensor,
        timestamp: entry.timestamp,
        value: Number(entry.value),
        unit: entry.unit
      }))
      .filter((entry) => Number.isFinite(entry.value));
  }

  private mapCombinedHistory(history: Array<{ sensor: string; timestamp: string; value: number; unit: string }>): HistoryPoint[] {
    return history
      .map((entry) => ({
        sensor: entry.sensor,
        timestamp: entry.timestamp,
        value: Number(entry.value),
        unit: entry.unit
      }))
      .filter((entry) => Number.isFinite(entry.value));
  }

  private buildTrendPath(values: number[], min: number, max: number): string {
    if (values.length === 0) {
      return '';
    }

    const step = values.length === 1 ? 0 : 100 / (values.length - 1);
    return values
      .map((value, index) => {
        const x = Number((index * step).toFixed(2));
        const y = Number((100 - this.normalizeToPercent(value, min, max)).toFixed(2));
        return `${index === 0 ? 'M' : 'L'} ${x} ${y}`;
      })
      .join(' ');
  }

  private getHistoryDelta(history: HistoryPoint[]): number | null {
    if (history.length < 2) {
      return null;
    }

    const current = history[history.length - 1].value;
    const previous = history[history.length - 2].value;
    return current - previous;
  }

  private normalizeToPercent(value: number | null, min: number, max: number): number {
    if (value === null) return 0;
    const clamped = Math.min(Math.max(value, min), max);
    return Math.round(((clamped - min) / (max - min)) * 100);
  }

  private scoreRange(value: number | null, min: number, max: number, tolerance: number): number | null {
    if (value === null) return null;

    if (value >= min && value <= max) {
      return 100;
    }

    const distance = value < min ? min - value : value - max;
    return Math.max(0, Math.round(100 - (distance / tolerance) * 100));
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

  private getDateRangeSlug(): string {
    const start = this.filterStart() || 'start';
    const end = this.filterEnd() || 'end';
    return `${start}-to-${end}`;
  }

  private formatDayLabel(timestamp: string): string {
    const parsed = new Date(timestamp);
    if (Number.isNaN(parsed.getTime())) {
      return timestamp;
    }

    return parsed.toLocaleDateString([], { weekday: 'short' });
  }
}
