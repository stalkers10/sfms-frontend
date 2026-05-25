import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, signal } from '@angular/core';
import { RouterModule } from '@angular/router';
import { forkJoin } from 'rxjs';
import { CommandHeaderComponent } from '../command-header/command-header';
import { ApiService } from '../services/api';
import { SystemSettingsService } from '../services/system-settings';

type SensorRecord = {
  name: string;
  value: number;
  unit: string;
  timestamp: string;
};

type HistoryPoint = {
  sensor: string;
  timestamp: string;
  value: number;
  unit: string;
};

type ViewMode = 'all' | 'crop-health' | 'climate-control' | 'drone-systems';

type SensorOption = {
  name: string;
  label: string;
  icon: string;
  modes: ViewMode[];
};

type HeatMarker = {
  sensor: string;
  top: string;
  left: string;
};

type SensorSnapshot = {
  value: number;
  unit: string;
  timestamp: string;
};

const HEATMAP_MIN_SCALE = 0.8;
const HEATMAP_MAX_SCALE = 1.6;
const HEATMAP_SCALE_STEP = 0.2;
const HEATMAP_BASE_HEIGHT = 420;

@Component({
  selector: 'app-field-telemetry',
  standalone: true,
  imports: [CommonModule, RouterModule, CommandHeaderComponent],
  templateUrl: './field-telemetry.html',
  styleUrls: ['./field-telemetry.scss']
})
export class FieldTelemetry implements OnInit, OnDestroy {
  readonly sensors = signal<SensorRecord[]>([]);
  readonly histories = signal<Record<string, HistoryPoint[]>>({
    'Soil Moisture': [],
    'Air Temperature': [],
    'Soil pH': [],
    'Drone Diagnostics': []
  });
  readonly selectedSensors = signal<string[]>([
    'Soil Moisture',
    'Air Temperature',
    'Soil pH',
    'Drone Diagnostics'
  ]);
  readonly viewMode = signal<ViewMode>('all');
  readonly searchTerm = signal('');
  readonly heatmapScale = signal(1);
  readonly lastRefreshAt = signal<string | null>(null);
  readonly loading = signal(true);

  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  readonly sensorOptions: SensorOption[] = [
    { name: 'Soil Moisture', label: 'Soil Moisture', icon: 'water_drop', modes: ['all', 'crop-health'] },
    { name: 'Air Temperature', label: 'Air Temperature', icon: 'thermostat', modes: ['all', 'climate-control'] },
    { name: 'Soil pH', label: 'Soil pH', icon: 'science', modes: ['all', 'crop-health'] },
    { name: 'Drone Diagnostics', label: 'Drone Diagnostics', icon: 'flight_takeoff', modes: ['all', 'drone-systems'] }
  ];

  readonly viewOptions: Array<{ value: ViewMode; label: string }> = [
    { value: 'all', label: 'All Metrics' },
    { value: 'crop-health', label: 'Crop Health' },
    { value: 'climate-control', label: 'Climate Control' },
    { value: 'drone-systems', label: 'Drone Systems' }
  ];

  readonly mapMarkers: HeatMarker[] = [
    { sensor: 'Soil Moisture', top: '26%', left: '31%' },
    { sensor: 'Air Temperature', top: '52%', left: '57%' },
    { sensor: 'Soil pH', top: '38%', left: '79%' },
    { sensor: 'Drone Diagnostics', top: '77%', left: '43%' }
  ];

  readonly visibleSensorNames = computed(() => {
    const selected = new Set(this.selectedSensors());
    const query = this.searchTerm().trim().toLowerCase();

    return this.sensorOptions
      .filter((option) => selected.has(option.name))
      .filter((option) => this.viewMode() === 'all' || option.modes.includes(this.viewMode()))
      .filter((option) => option.label.toLowerCase().includes(query))
      .map((option) => option.name);
  });

  constructor(
    private api: ApiService,
    private systemSettings: SystemSettingsService
  ) {}

  ngOnInit() {
    this.systemSettings.loadSettings().subscribe({
      next: () => {
        this.fetchTelemetry();
        this.startRefreshLoop();
      },
      error: () => {
        this.fetchTelemetry();
        this.startRefreshLoop();
      }
    });
  }

  ngOnDestroy() {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
    }
  }

  setSearchTerm(value: string): void {
    this.searchTerm.set(value ?? '');
  }

  setViewMode(mode: ViewMode): void {
    this.viewMode.set(mode);
  }

  toggleSensor(name: string): void {
    const current = this.selectedSensors();
    if (current.includes(name)) {
      this.selectedSensors.set(current.filter((item) => item !== name));
      return;
    }

    this.selectedSensors.set([...current, name]);
  }

  zoomInHeatmap(): void {
    this.heatmapScale.set(Math.min(HEATMAP_MAX_SCALE, Number((this.heatmapScale() + HEATMAP_SCALE_STEP).toFixed(2))));
  }

  zoomOutHeatmap(): void {
    this.heatmapScale.set(Math.max(HEATMAP_MIN_SCALE, Number((this.heatmapScale() - HEATMAP_SCALE_STEP).toFixed(2))));
  }

  resetHeatmapView(): void {
    this.heatmapScale.set(1);
  }

  canZoomIn(): boolean {
    return this.heatmapScale() < HEATMAP_MAX_SCALE;
  }

  canZoomOut(): boolean {
    return this.heatmapScale() > HEATMAP_MIN_SCALE;
  }

  getHeatmapZoomLabel(): string {
    return `${Math.round(this.heatmapScale() * 100)}%`;
  }

  getHeatmapCanvasWidthPercent(): number {
    return this.heatmapScale() * 100;
  }

  getHeatmapCanvasHeight(): number {
    return Math.round(HEATMAP_BASE_HEIGHT * this.heatmapScale());
  }

  getSensor(name: string): SensorRecord | null {
    return this.sensors().find((sensor) => sensor.name === name) ?? null;
  }

  getSensorValue(name: string): number | null {
    return this.getSensorSnapshot(name)?.value ?? null;
  }

  getSensorDisplay(name: string, fractionDigits = 1): string {
    const value = this.getSensorValue(name);
    return value === null ? '--' : value.toFixed(fractionDigits);
  }

  getVisibleMarkers(): HeatMarker[] {
    const visible = new Set(this.visibleSensorNames());
    return this.mapMarkers.filter((marker) => visible.has(marker.sensor));
  }

  getVisibleChartSensors(): string[] {
    const visible = new Set(this.visibleSensorNames());
    return this.sensorOptions
      .map((option) => option.name)
      .filter((name) => visible.has(name) && this.getHistory(name).length > 1);
  }

  getSensorInventoryLabel(): string {
    return `${this.getLiveSensorCount()} / 4`;
  }

  getLiveRefreshLabel(): string {
    if (!this.systemSettings.isFarmLocationConfigured()) {
      return 'Set the farm location in System Settings to start live telemetry.';
    }

    if (this.loading() && !this.lastRefreshAt()) {
      return 'Loading live readings...';
    }

    const lastRefreshAt = this.lastRefreshAt();
    if (!lastRefreshAt) {
      return 'Waiting for live readings';
    }

    return `Live refresh: ${this.formatTimestamp(lastRefreshAt)}`;
  }

  getOptimalPercent(): number {
    return this.getStatusPercent('optimal');
  }

  getWarningPercent(): number {
    return this.getStatusPercent('warning');
  }

  getCriticalPercent(): number {
    return this.getStatusPercent('critical');
  }

  getMarkerClass(sensor: string): 'optimal' | 'warning' | 'critical' | 'info' {
    return this.getSensorStatusClass(sensor);
  }

  getSensorStatusClass(sensor: string): 'optimal' | 'warning' | 'critical' | 'info' {
    const value = this.getSensorValue(sensor);
    if (value === null) return 'info';

    if (sensor === 'Soil Moisture') {
      if (value < this.systemSettings.getMoistureMinimum()) return 'critical';
      if (value > 70) return 'warning';
      return 'optimal';
    }

    if (sensor === 'Air Temperature') {
      if (value > this.systemSettings.getMaxAirTemperature()) return 'critical';
      if (value < 20) return 'warning';
      return 'optimal';
    }

    if (sensor === 'Soil pH') {
      return value < this.systemSettings.getSoilPhMin() || value > this.systemSettings.getSoilPhMax() ? 'warning' : 'optimal';
    }

    if (sensor === 'Drone Diagnostics') {
      if (value < 15) return 'critical';
      if (value < 30) return 'warning';
      return 'optimal';
    }

    return 'info';
  }

  getSensorStatusLabel(sensor: string): string {
    const tone = this.getSensorStatusClass(sensor);
    if (tone === 'critical') return 'Critical';
    if (tone === 'warning') return 'Attention';
    if (tone === 'info') return 'Waiting';
    return 'Nominal';
  }

  getSensorTrendText(sensor: string): string {
    const value = this.getSensorValue(sensor);
    if (value === null) return 'Waiting for live telemetry';

    if (sensor === 'Soil Moisture') {
      if (value < this.systemSettings.getMoistureMinimum()) return 'Below irrigation threshold';
      if (value > 70) return 'Above optimal moisture band';
      return 'Moisture remains within target';
    }

    if (sensor === 'Air Temperature') {
      if (value < 20) return 'Cooler than preferred range';
      if (value > this.systemSettings.getMaxAirTemperature()) return 'Ventilation threshold exceeded';
      return 'Stable within preferred range';
    }

    if (sensor === 'Soil pH') {
      if (value < this.systemSettings.getSoilPhMin() || value > this.systemSettings.getSoilPhMax()) return 'Nutrient balance needs review';
      return 'pH remains in the comfort zone';
    }

    if (sensor === 'Drone Diagnostics') {
      if (value < 15) return 'Recharge before next aerial sweep';
      if (value < 30) return 'Battery reserve is getting low';
      return 'Drone subsystem is ready for redeployment';
    }

    return 'Stable';
  }

  getSensorUnit(sensor: string): string {
    return this.getSensorSnapshot(sensor)?.unit ?? '';
  }

  getSensorIcon(sensor: string): string {
    return this.sensorOptions.find((option) => option.name === sensor)?.icon ?? 'sensors';
  }

  getSensorPrecision(sensor: string): number {
    if (sensor === 'Soil pH') return 2;
    if (sensor === 'Drone Diagnostics') return 0;
    return 1;
  }

  getSensorTimestamp(sensor: string): string {
    const timestamp = this.getSensorSnapshot(sensor)?.timestamp;
    if (!timestamp) return 'Awaiting update';
    return this.formatTimestamp(timestamp);
  }

  getHistory(sensor: string): HistoryPoint[] {
    return this.histories()[sensor] ?? [];
  }

  getHistoryPath(sensor: string): string {
    const values = this.getHistory(sensor).map((entry) => entry.value);
    const [min, max] = this.getSensorBounds(sensor);
    return this.buildTrendPath(values, min, max);
  }

  getHistoryColor(sensor: string): string {
    if (sensor === 'Soil Moisture') return '#1570ef';
    if (sensor === 'Air Temperature') return '#d9485f';
    if (sensor === 'Soil pH') return '#d97706';
    return '#0f766e';
  }

  private fetchTelemetry(): void {
    if (this.sensors().length === 0 && this.lastRefreshAt() === null) {
      this.loading.set(true);
    }

    forkJoin({
      latest: this.api.getLatestSensors(),
      moisture: this.api.getSensorHistory('Soil Moisture', 12),
      temperature: this.api.getSensorHistory('Air Temperature', 12),
      ph: this.api.getSensorHistory('Soil pH', 12),
      drone: this.api.getSensorHistory('Drone Diagnostics', 12)
    }).subscribe({
      next: ({ latest, moisture, temperature, ph, drone }) => {
        const latestSensors = (latest.sensors ?? [])
          .map((sensor: SensorRecord) => ({
            name: sensor.name,
            value: Number(sensor.value),
            unit: sensor.unit,
            timestamp: sensor.timestamp
          }))
          .filter((sensor: SensorRecord) => Number.isFinite(sensor.value));

        const mappedHistories = {
          'Soil Moisture': this.mapHistory('Soil Moisture', moisture.history ?? []),
          'Air Temperature': this.mapHistory('Air Temperature', temperature.history ?? []),
          'Soil pH': this.mapHistory('Soil pH', ph.history ?? []),
          'Drone Diagnostics': this.mapHistory('Drone Diagnostics', drone.history ?? [])
        };

        this.sensors.set(latestSensors);
        this.histories.set(mappedHistories);
        this.lastRefreshAt.set(this.getNewestTimestamp(latestSensors, mappedHistories));
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
      }
    });
  }

  private getSensorSnapshot(sensor: string): SensorSnapshot | null {
    const latestSensor = this.getSensor(sensor);
    if (latestSensor) {
      return {
        value: latestSensor.value,
        unit: latestSensor.unit,
        timestamp: latestSensor.timestamp
      };
    }

    const history = this.getHistory(sensor);
    if (history.length === 0) {
      return null;
    }

    const latestHistory = history[history.length - 1];
    return {
      value: latestHistory.value,
      unit: latestHistory.unit,
      timestamp: latestHistory.timestamp
    };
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

  private getLiveSensorCount(): number {
    return this.sensorOptions
      .map((option) => option.name)
      .filter((name) => this.getSensorSnapshot(name) !== null).length;
  }

  private getStatusPercent(status: 'optimal' | 'warning' | 'critical'): number {
    const sensorsWithData = this.sensorOptions
      .map((option) => option.name)
      .filter((name) => this.getSensorSnapshot(name) !== null);

    if (sensorsWithData.length === 0) return 0;

    const count = sensorsWithData.filter((sensor) => this.getSensorStatusClass(sensor) === status).length;
    return Math.round((count / sensorsWithData.length) * 100);
  }

  private getSensorBounds(sensor: string): [number, number] {
    if (sensor === 'Soil Moisture') return [0, 100];
    if (sensor === 'Air Temperature') return [0, Math.max(50, this.systemSettings.getMaxAirTemperature() + 10)];
    if (sensor === 'Soil pH') return [4, 10];
    return [0, 100];
  }

  private startRefreshLoop(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }

    const refreshInterval = this.systemSettings.getRefreshIntervalMs();
    if (refreshInterval > 0) {
      this.refreshTimer = setInterval(() => this.fetchTelemetry(), refreshInterval);
    }
  }

  private buildTrendPath(values: number[], min: number, max: number): string {
    if (values.length === 0) return '';

    const step = values.length === 1 ? 0 : 100 / (values.length - 1);
    return values
      .map((value, index) => {
        const x = Number((index * step).toFixed(2));
        const y = Number((100 - this.normalizeToPercent(value, min, max)).toFixed(2));
        return `${index === 0 ? 'M' : 'L'} ${x} ${y}`;
      })
      .join(' ');
  }

  private normalizeToPercent(value: number, min: number, max: number): number {
    const clamped = Math.min(Math.max(value, min), max);
    return Math.round(((clamped - min) / (max - min)) * 100);
  }

  private getNewestTimestamp(
    latestSensors: SensorRecord[],
    histories: Record<string, HistoryPoint[]>
  ): string | null {
    const timestamps = [
      ...latestSensors.map((sensor) => sensor.timestamp),
      ...Object.values(histories).flat().map((entry) => entry.timestamp)
    ].filter(Boolean);

    if (timestamps.length === 0) {
      return null;
    }

    return timestamps.reduce((latest, current) => {
      if (!latest) return current;
      return new Date(current).getTime() > new Date(latest).getTime() ? current : latest;
    }, timestamps[0]);
  }

  private formatTimestamp(timestamp: string): string {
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
}
