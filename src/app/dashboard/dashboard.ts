import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, signal } from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { CommandHeaderComponent } from '../command-header/command-header';
import { ApiService } from '../services/api';
import { SystemSettingsService } from '../services/system-settings';

type SensorRecord = {
  name: string;
  value: number;
  unit: string;
  timestamp: string;
};

type AlertRecord = {
  level: string;
  message: string;
  timestamp?: string;
};

type MoistureBar = {
  height: number;
  color: string;
  label: string;
};

type ActuatorState = {
  active: boolean;
  label: string;
};

type SystemStatus = {
  networkLabel: string;
  networkLevel: 'optimal' | 'warning' | 'critical' | 'info';
  operationsLabel: string;
  engineState: string;
  emergencyStopActive: boolean;
  locationConfigured?: boolean;
  lastSyncAt: string | null;
  lastStopReason: string | null;
  telemetryFreshnessSeconds: number | null;
  sensorsOnline: number;
  expectedSensors: number;
  summary: string;
};

type FarmImage = {
  id: string;
  title: string;
  subtitle: string;
  sector: string | null;
  description: string;
  imageUrl: string;
  capturedAt: string | null;
  featured: boolean;
};

type WeatherCurrent = {
  temperatureC: number | null;
  feelsLikeC: number | null;
  humidityPercent: number | null;
  pressureHpa: number | null;
  condition: string;
  description: string;
  iconUrl: string | null;
  updatedAt: string | null;
};

type WeatherForecastSlot = {
  timestamp: string | null;
  temperatureC: number | null;
  condition: string;
  description: string;
  iconUrl: string | null;
  rainChancePercent: number | null;
};

type WeatherOverview = {
  available: boolean;
  locationConfigured: boolean;
  source: string;
  locationLabel: string;
  latitude: number | null;
  longitude: number | null;
  message: string;
  current: WeatherCurrent | null;
  forecast: WeatherForecastSlot[];
};

type SearchSection = {
  id: string;
  label: string;
  terms: string[];
};

const DEFAULT_ACTUATORS: { waterPumps: ActuatorState; greenhouseFans: ActuatorState } = {
  waterPumps: { active: false, label: 'Awaiting telemetry' },
  greenhouseFans: { active: false, label: 'Awaiting telemetry' }
};

const DEFAULT_STATUS: SystemStatus = {
  networkLabel: 'Waiting for readings',
  networkLevel: 'warning',
  operationsLabel: 'Ready to start',
  engineState: 'awaiting-startup',
  emergencyStopActive: false,
  lastSyncAt: null,
  lastStopReason: null,
  telemetryFreshnessSeconds: null,
  sensorsOnline: 0,
  expectedSensors: 4,
  summary: 'Waiting for live farm readings to appear.'
};

const DEFAULT_WEATHER: WeatherOverview = {
  available: false,
  locationConfigured: false,
  source: 'Agromonitoring Weather',
  locationLabel: 'Farm center not set',
  latitude: null,
  longitude: null,
  message: 'Set the farm location in System Settings to enable weather.',
  current: null,
  forecast: []
};

const SEARCH_SECTIONS: SearchSection[] = [
  { id: 'soil-moisture-card', label: 'Soil Moisture', terms: ['soil moisture', 'moisture', 'irrigation', 'water'] },
  { id: 'temperature-card', label: 'Ambient Temperature', terms: ['temperature', 'air temperature', 'ambient temperature', 'heat'] },
  { id: 'ph-card', label: 'Soil pH', terms: ['ph', 'soil ph', 'soil health'] },
  { id: 'water-pumps-card', label: 'Water Pumps', terms: ['water pumps', 'pump', 'irrigation system'] },
  { id: 'fans-card', label: 'Greenhouse Fans', terms: ['greenhouse fans', 'fans', 'cooling'] },
  { id: 'hero-gallery-card', label: 'Farm Visual Feed', terms: ['gallery', 'farm image', 'visual feed', 'sector image', 'drone'] },
  { id: 'alerts-panel', label: 'Integrated Alerts', terms: ['alerts', 'warning', 'critical', 'notifications'] },
  { id: 'automation-panel', label: 'Automation Status', terms: ['automation', 'actuators', 'system health'] },
  { id: 'weather-panel', label: 'Farm Weather', terms: ['weather', 'forecast', 'current weather', 'humidity', 'openweather'] }
];

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, RouterModule, CommandHeaderComponent],
  templateUrl: './dashboard.html',
  styleUrls: ['./dashboard.scss']
})
export class Dashboard implements OnInit, OnDestroy {
  readonly sensors = signal<SensorRecord[]>([]);
  readonly alerts = signal<AlertRecord[]>([]);
  readonly actuators = signal(DEFAULT_ACTUATORS);
  readonly lastSyncAt = signal<string | null>(null);
  readonly moistureHistory = signal<number[]>([]);
  readonly searchQuery = signal('');
  readonly searchFeedback = signal('Press Enter to jump to a command center panel.');
  readonly highlightedSection = signal('');
  readonly systemStatus = signal<SystemStatus>(DEFAULT_STATUS);
  readonly farmGallery = signal<FarmImage[]>([]);
  readonly weather = signal<WeatherOverview>(DEFAULT_WEATHER);
  readonly activeFarmImageIndex = signal(0);
  readonly galleryHint = signal('');
  user: any = {};
  private interval: ReturnType<typeof setInterval> | null = null;
  private highlightTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private api: ApiService,
    private router: Router,
    private systemSettings: SystemSettingsService
  ) {}

  ngOnInit() {
    this.user = JSON.parse(localStorage.getItem('sfms_user') || '{}');
    this.systemSettings.loadSettings().subscribe({
      next: () => {
        this.fetchAll();
        this.startRefreshLoop();
      },
      error: () => {
        this.fetchAll();
        this.startRefreshLoop();
      }
    });
  }

  ngOnDestroy() {
    if (this.interval) {
      clearInterval(this.interval);
    }

    if (this.highlightTimer) {
      clearTimeout(this.highlightTimer);
    }
  }

  fetchAll() {
    this.api.getLatestSensors().subscribe({
      next: (response) => {
        const sensors = response.sensors ?? [];
        this.sensors.set(sensors);

        const latestTimestamp = this.getLatestTimestampFromSensors(sensors);
        this.lastSyncAt.set(latestTimestamp);
      }
    });

    this.api.getAlerts().subscribe({
      next: (response) => {
        this.alerts.set(response.alerts ?? []);
      }
    });

    this.api.getActuators().subscribe({
      next: (response) => {
        this.actuators.set(response.actuators ?? this.actuators());
      }
    });

    this.api.getSensorHistory('Soil Moisture', 6).subscribe({
      next: (response) => {
        this.moistureHistory.set(
          (response.history ?? [])
            .map((entry: { value: number }) => Number(entry.value))
            .filter((value: number) => Number.isFinite(value))
        );
      }
    });

    this.api.getSystemStatus().subscribe({
      next: (response) => {
        const status = { ...DEFAULT_STATUS, ...(response.status ?? {}) };
        this.systemStatus.set(status);
        this.lastSyncAt.set(status.lastSyncAt ?? null);
      },
      error: () => {
        this.systemStatus.set({
          ...this.systemStatus(),
          networkLabel: 'Unavailable',
          networkLevel: 'critical',
          summary: 'The command center could not refresh live farm data just now.'
        });
      }
    });

    this.api.getFarmGallery().subscribe({
      next: (response) => {
        const images = response.images ?? [];
        this.farmGallery.set(images);
        this.galleryHint.set(response.emptyStateHint ?? '');

        if (images.length === 0) {
          this.activeFarmImageIndex.set(0);
        } else if (this.activeFarmImageIndex() >= images.length) {
          this.activeFarmImageIndex.set(0);
        }
      }
    });

    this.api.getWeatherOverview().subscribe({
      next: (response) => {
        this.weather.set(this.normalizeWeather(response.weather));
      },
      error: (error) => {
        this.weather.set({
          ...DEFAULT_WEATHER,
          locationConfigured: this.systemStatus().locationConfigured !== false,
          locationLabel: this.systemStatus().locationConfigured === false ? 'Farm center not set' : 'Saved farm center',
          message: error?.error?.message || 'Current weather could not be loaded right now.'
        });
      }
    });
  }

  setSearchQuery(value: string) {
    this.searchQuery.set(value);

    if (!value.trim()) {
      this.searchFeedback.set('Press Enter to jump to a command center panel.');
      this.highlightedSection.set('');
    }
  }

  runSearch() {
    const query = this.searchQuery().trim().toLowerCase();
    if (!query) {
      this.searchFeedback.set('Press Enter to jump to a command center panel.');
      return;
    }

    const sectionMatch = SEARCH_SECTIONS.find((section) =>
      section.terms.some((term) => term.includes(query) || query.includes(term))
    );

    if (sectionMatch) {
      this.focusSection(sectionMatch.id, `Jumped to ${sectionMatch.label}.`);
      return;
    }

    const matchingAlerts = this.getVisibleAlerts(query);
    if (matchingAlerts.length > 0) {
      this.focusSection(
        'alerts-panel',
        `Showing ${matchingAlerts.length} matching alert${matchingAlerts.length === 1 ? '' : 's'}.`
      );
      return;
    }

    this.searchFeedback.set(`No command center panel matched "${this.searchQuery()}".`);
  }

  viewAllAlerts() {
    const search = this.searchQuery().trim();
    void this.router.navigate(['/alerts'], {
      queryParams: search ? { q: search } : {}
    });
  }

  showNextFarmImage() {
    if (this.farmGallery().length < 2) {
      return;
    }

    this.activeFarmImageIndex.set((this.activeFarmImageIndex() + 1) % this.farmGallery().length);
  }

  getVisibleAlerts(query = this.searchQuery().trim().toLowerCase()): AlertRecord[] {
    if (!query) {
      return this.alerts();
    }

    return this.alerts().filter((alert) =>
      `${alert.level} ${alert.message} ${alert.timestamp ?? ''}`.toLowerCase().includes(query)
    );
  }

  getSensor(name: string): SensorRecord | null {
    return this.sensors().find((sensor) => sensor.name === name) ?? null;
  }

  getSensorValue(name: string): number | null {
    const value = this.getSensor(name)?.value;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  getSensorDisplay(name: string, fractionDigits = 1): string {
    const value = this.getSensorValue(name);
    return value === null ? '--' : value.toFixed(fractionDigits);
  }

  getMoistureStatus(): 'info' | 'warning' | 'critical' | 'optimal' {
    const value = this.getSensorValue('Soil Moisture');
    if (value === null) return 'info';
    if (value < this.systemSettings.getMoistureMinimum()) return 'warning';
    if (value > 70) return 'critical';
    return 'optimal';
  }

  getMoistureStatusLabel(): string {
    const status = this.getMoistureStatus();
    if (status === 'warning') return 'Warning';
    if (status === 'critical') return 'Critical';
    if (status === 'info') return 'Waiting';
    return 'Optimal';
  }

  getTempStatus(): 'info' | 'warning' | 'optimal' {
    const value = this.getSensorValue('Air Temperature');
    if (value === null) return 'info';
    return value > this.systemSettings.getMaxAirTemperature() ? 'warning' : 'optimal';
  }

  getTempStatusLabel(): string {
    const status = this.getTempStatus();
    if (status === 'warning') return 'Warning';
    if (status === 'info') return 'Waiting';
    return 'Optimal';
  }

  getMoistureBars(): MoistureBar[] {
    if (this.moistureHistory().length === 0) {
      return Array.from({ length: 6 }, () => ({
        height: 14,
        color: '#d7dfda',
        label: 'Waiting for readings'
      }));
    }

    return this.moistureHistory().map((value) => ({
      height: 14 + (this.clamp(value, 0, 100) / 100) * 36,
      color: this.getMoistureBarColor(value),
      label: `${value.toFixed(1)}%`
    }));
  }

  getTemperatureRangeSummary(): string {
    const value = this.getSensorValue('Air Temperature');
    const maxTemperature = this.systemSettings.getMaxAirTemperature();
    if (value === null) return `Target range: 20-${maxTemperature.toFixed(1)} deg C`;
    if (value < 20) return `Below target | target 20-${maxTemperature.toFixed(1)} deg C`;
    if (value > maxTemperature) return `Above target | target 20-${maxTemperature.toFixed(1)} deg C`;
    return `Within target | target 20-${maxTemperature.toFixed(1)} deg C`;
  }

  getPhIndicatorLeft(): string {
    const value = this.getSensorValue('Soil pH');
    if (value === null) return '50%';

    const normalized = ((this.clamp(value, 4, 10) - 4) / 6) * 100;
    return `${normalized}%`;
  }

  getSensorsOnlineLabel(): string {
    const status = this.systemStatus();
    const onlineCount = status.sensorsOnline || this.sensors().length;
    const expectedCount = status.expectedSensors || 4;
    return `${onlineCount} / ${expectedCount}`;
  }

  getSystemHealthLabel(): string {
    if (this.systemStatus().locationConfigured === false) return 'Setup';
    if (this.systemStatus().emergencyStopActive) return 'Paused';
    if (this.alerts().some((alert) => alert.level === 'CRITICAL')) return 'Critical';
    if (this.alerts().some((alert) => alert.level === 'WARNING')) return 'Warning';
    if (this.sensors().length === 0) return 'Waiting';
    return 'Optimal';
  }

  getLastSyncDisplay(): string {
    return this.formatTimestamp(this.lastSyncAt() || this.systemStatus().lastSyncAt || undefined);
  }

  getAlertTimestamp(alert: { timestamp?: string }): string {
    return this.formatTimestamp(alert.timestamp);
  }

  getActuatorStateLabel(key: 'waterPumps' | 'greenhouseFans'): string {
    return this.actuators()[key]?.label ?? 'Awaiting telemetry';
  }

  getDroneBatterySummary(): string {
    const value = this.getSensorValue('Drone Diagnostics');
    return value === null ? 'Awaiting scan' : `${value.toFixed(0)}% battery`;
  }

  getAutomationSummary(): string {
    if (this.systemStatus().locationConfigured === false) {
      return 'Save the farm center and farm diameter in System Settings before automation can begin.';
    }

    if (this.systemStatus().emergencyStopActive) {
      return 'Automation is paused until you resume farm operations.';
    }

    if (!this.systemSettings.getSnapshot().autonomousPumpOverrides) {
      return 'Automatic irrigation is turned off. Soil moisture alerts will still appear for manual action.';
    }

    if (this.alerts().length > 0) {
      return `${this.alerts().length} active alert${this.alerts().length === 1 ? '' : 's'} currently influencing automation.`;
    }

    if (this.sensors().length === 0) {
      return 'Waiting for live field readings before updating automation guidance.';
    }

    return 'All threshold rules are currently within their expected operating bands.';
  }

  getWeatherTemperatureDisplay(): string {
    return this.formatWeatherValue(this.weather().current?.temperatureC, 1);
  }

  getWeatherFeelsLikeDisplay(): string {
    return this.formatWeatherValue(this.weather().current?.feelsLikeC, 1);
  }

  getWeatherHumidityDisplay(): string {
    const humidity = this.weather().current?.humidityPercent;
    return humidity === null || humidity === undefined ? '--' : `${humidity.toFixed(0)}%`;
  }

  getWeatherUpdatedDisplay(): string {
    return this.formatTimestamp(this.weather().current?.updatedAt || undefined);
  }

  getWeatherForecast(): WeatherForecastSlot[] {
    return this.weather().forecast.slice(0, 3);
  }

  getWeatherForecastTime(entry: WeatherForecastSlot): string {
    if (!entry.timestamp) {
      return 'Soon';
    }

    const parsed = new Date(entry.timestamp);
    if (Number.isNaN(parsed.getTime())) {
      return 'Soon';
    }

    return parsed.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  getWeatherForecastTemperature(entry: WeatherForecastSlot): string {
    return `${this.formatWeatherValue(entry.temperatureC, 1)} deg C`;
  }

  getWeatherRainChance(entry: WeatherForecastSlot): string {
    if (entry.rainChancePercent === null || entry.rainChancePercent === undefined) {
      return 'No rain data';
    }

    return `${entry.rainChancePercent.toFixed(0)}% rain chance`;
  }

  getNetworkDotClass(): string {
    const level = this.systemStatus().networkLevel;
    if (level === 'critical') return 'red';
    if (level === 'warning') return 'amber';
    if (level === 'info') return 'slate';
    return 'green';
  }

  getActiveFarmImage(): FarmImage | null {
    const images = this.farmGallery();
    if (images.length === 0) {
      return null;
    }

    return images[this.activeFarmImageIndex() % images.length] ?? null;
  }

  getHeroBackground(): string | null {
    const image = this.getActiveFarmImage();
    return image ? `url('${image.imageUrl}')` : null;
  }

  getHeroKicker(): string {
    return this.getActiveFarmImage() ? 'Farm Visual Feed' : 'Drone Diagnostics';
  }

  getHeroTitle(): string {
    return this.getActiveFarmImage()?.title || 'Sector telemetry snapshot';
  }

  getHeroDescription(): string {
    const image = this.getActiveFarmImage();
    if (image) {
      return [image.subtitle, image.sector ? `Sector: ${image.sector}` : null, `Last sync ${this.getLastSyncDisplay()}`]
        .filter(Boolean)
        .join(' | ');
    }

    return `${this.getDroneBatterySummary()} | Latest command stream synced ${this.getLastSyncDisplay()}`;
  }

  getHeroCaption(): string {
    const image = this.getActiveFarmImage();
    if (image) {
      const capturedAt = image.capturedAt ? `Captured ${this.formatTimestamp(image.capturedAt)}` : null;
      return [image.description, capturedAt].filter(Boolean).join(' | ');
    }

    return this.galleryHint() || 'Add farm photos to the gallery to show this area on the command center.';
  }

  getHeroActionLabel(): string {
    return this.farmGallery().length > 1 ? 'Next farm image' : 'Farm gallery';
  }

  logout() {
    localStorage.clear();
    void this.router.navigate(['/auth']);
  }

  private focusSection(id: string, message: string) {
    this.highlightedSection.set(id);
    this.searchFeedback.set(message);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });

    if (this.highlightTimer) {
      clearTimeout(this.highlightTimer);
    }

    this.highlightTimer = setTimeout(() => this.highlightedSection.set(''), 2200);
  }

  private getLatestTimestampFromSensors(sensors: SensorRecord[]): string | null {
    return sensors.reduce<string | null>((latest, sensor) => {
      if (!sensor.timestamp) return latest;
      return latest === null || sensor.timestamp > latest ? sensor.timestamp : latest;
    }, null);
  }

  private getMoistureBarColor(value: number): string {
    if (value < this.systemSettings.getMoistureMinimum()) return '#ffb3b3';
    if (value > 70) return '#ffd7a8';
    return '#b3f0cb';
  }

  private normalizeWeather(payload: Partial<WeatherOverview> | null | undefined): WeatherOverview {
    const source = payload ?? {};
    const currentPayload = source.current ?? null;
    const forecastPayload = Array.isArray(source.forecast) ? source.forecast : [];

    return {
      available: Boolean(source.available),
      locationConfigured: source.locationConfigured !== false,
      source: typeof source.source === 'string' && source.source.trim() ? source.source : 'Agromonitoring Weather',
      locationLabel: typeof source.locationLabel === 'string' && source.locationLabel.trim()
        ? source.locationLabel
        : 'Saved farm center',
      latitude: this.normalizeNullableNumber(source.latitude, 6),
      longitude: this.normalizeNullableNumber(source.longitude, 6),
      message: typeof source.message === 'string' && source.message.trim()
        ? source.message
        : DEFAULT_WEATHER.message,
      current: currentPayload ? {
        temperatureC: this.normalizeNullableNumber(currentPayload.temperatureC, 1),
        feelsLikeC: this.normalizeNullableNumber(currentPayload.feelsLikeC, 1),
        humidityPercent: this.normalizeNullableNumber(currentPayload.humidityPercent, 0),
        pressureHpa: this.normalizeNullableNumber(currentPayload.pressureHpa, 0),
        condition: typeof currentPayload.condition === 'string' && currentPayload.condition.trim()
          ? currentPayload.condition
          : 'Weather',
        description: typeof currentPayload.description === 'string' && currentPayload.description.trim()
          ? currentPayload.description
          : 'Current conditions',
        iconUrl: typeof currentPayload.iconUrl === 'string' && currentPayload.iconUrl.trim()
          ? currentPayload.iconUrl
          : null,
        updatedAt: typeof currentPayload.updatedAt === 'string' && currentPayload.updatedAt.trim()
          ? currentPayload.updatedAt
          : null
      } : null,
      forecast: forecastPayload.map((entry) => ({
        timestamp: typeof entry.timestamp === 'string' && entry.timestamp.trim() ? entry.timestamp : null,
        temperatureC: this.normalizeNullableNumber(entry.temperatureC, 1),
        condition: typeof entry.condition === 'string' && entry.condition.trim() ? entry.condition : 'Forecast',
        description: typeof entry.description === 'string' && entry.description.trim()
          ? entry.description
          : 'Forecast conditions',
        iconUrl: typeof entry.iconUrl === 'string' && entry.iconUrl.trim() ? entry.iconUrl : null,
        rainChancePercent: this.normalizeNullableNumber(entry.rainChancePercent, 0)
      }))
    };
  }

  private startRefreshLoop(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }

    const refreshInterval = this.systemSettings.getRefreshIntervalMs();
    if (refreshInterval > 0) {
      this.interval = setInterval(() => this.fetchAll(), refreshInterval);
    }
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
  }

  private normalizeNullableNumber(value: unknown, fractionDigits = 1): number | null {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Number(parsed.toFixed(fractionDigits)) : null;
  }

  private formatWeatherValue(value: number | null | undefined, fractionDigits = 1): string {
    return value === null || value === undefined ? '--' : value.toFixed(fractionDigits);
  }

  private formatTimestamp(timestamp?: string): string {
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
}
