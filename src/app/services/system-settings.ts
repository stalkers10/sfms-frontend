import { Injectable, signal } from '@angular/core';
import { finalize, map, Observable, of, shareReplay, tap } from 'rxjs';
import { ApiService } from './api';

export type FarmBoundaryPoint = {
  label: string;
  bearingDegrees: number;
  latitude: number;
  longitude: number;
};

export type SystemSettings = {
  moistureMinimum: number;
  maxAirTemperature: number;
  soilPhMin: number;
  soilPhMax: number;
  syncRateMinutes: number;
  autonomousPumpOverrides: boolean;
  farmLocationConfigured: boolean;
  farmCenterLatitude: number | null;
  farmCenterLongitude: number | null;
  farmDiameterMeters: number | null;
  farmRadiusMeters: number | null;
  farmCoverageAreaSquareMeters: number | null;
  farmLocationCapturedAt: string | null;
  farmBoundaryPoints: FarmBoundaryPoint[];
  liveDataSourceUrl: string;
  updatedAt: string | null;
};

const SETTINGS_CACHE_KEY = 'sfms_system_settings';
const READ_ONLY_DATA_SOURCE_URL = 'https://home.agromonitoring.com/users/api-keys';
const ALLOWED_SYNC_RATES = new Set([0, 2, 10, 60]);

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  moistureMinimum: 32,
  maxAirTemperature: 35,
  soilPhMin: 6.0,
  soilPhMax: 7.5,
  syncRateMinutes: 2,
  autonomousPumpOverrides: true,
  farmLocationConfigured: false,
  farmCenterLatitude: null,
  farmCenterLongitude: null,
  farmDiameterMeters: null,
  farmRadiusMeters: null,
  farmCoverageAreaSquareMeters: null,
  farmLocationCapturedAt: null,
  farmBoundaryPoints: [],
  liveDataSourceUrl: READ_ONLY_DATA_SOURCE_URL,
  updatedAt: null
};

@Injectable({ providedIn: 'root' })
export class SystemSettingsService {
  readonly settings = signal<SystemSettings>(this.readCachedSettings());
  readonly loaded = signal(false);

  private loadRequest$: Observable<SystemSettings> | null = null;

  constructor(private api: ApiService) {}

  loadSettings(force = false): Observable<SystemSettings> {
    if (this.loaded() && !force) {
      return of(this.settings());
    }

    if (this.loadRequest$ && !force) {
      return this.loadRequest$;
    }

    this.loadRequest$ = this.api.getSystemSettings().pipe(
      map((response) => this.normalizeSettings(response.settings)),
      tap((settings) => {
        this.applySettings(settings);
        this.loaded.set(true);
      }),
      finalize(() => {
        this.loadRequest$ = null;
      }),
      shareReplay(1)
    );

    return this.loadRequest$;
  }

  saveSettings(payload: SystemSettings): Observable<SystemSettings> {
    return this.api.updateSystemSettings(this.normalizeSettings(payload)).pipe(
      map((response) => this.normalizeSettings(response.settings ?? payload)),
      tap((settings) => {
        this.applySettings(settings);
        this.loaded.set(true);
      })
    );
  }

  getSnapshot(): SystemSettings {
    return this.settings();
  }

  getRefreshIntervalMs(): number {
    const minutes = this.settings().syncRateMinutes;
    return minutes > 0 ? minutes * 60_000 : 0;
  }

  getMoistureMinimum(): number {
    return this.settings().moistureMinimum;
  }

  getMaxAirTemperature(): number {
    return this.settings().maxAirTemperature;
  }

  getSoilPhMin(): number {
    return this.settings().soilPhMin;
  }

  getSoilPhMax(): number {
    return this.settings().soilPhMax;
  }

  isFarmLocationConfigured(): boolean {
    return this.settings().farmLocationConfigured;
  }

  private applySettings(settings: SystemSettings): void {
    this.settings.set(settings);
    localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(settings));
  }

  private readCachedSettings(): SystemSettings {
    try {
      const raw = localStorage.getItem(SETTINGS_CACHE_KEY);
      if (!raw) {
        return { ...DEFAULT_SYSTEM_SETTINGS };
      }

      return this.normalizeSettings(JSON.parse(raw));
    } catch {
      return { ...DEFAULT_SYSTEM_SETTINGS };
    }
  }

  private normalizeSettings(payload: Partial<SystemSettings> | null | undefined): SystemSettings {
    const source = payload ?? {};
    const syncRate = Number(source.syncRateMinutes);
    let soilPhMin = this.normalizeNumber(source.soilPhMin, DEFAULT_SYSTEM_SETTINGS.soilPhMin, 0, 14, 1);
    let soilPhMax = this.normalizeNumber(source.soilPhMax, DEFAULT_SYSTEM_SETTINGS.soilPhMax, 0, 14, 1);
    const farmCenterLatitude = this.normalizeNullableNumber(source.farmCenterLatitude, -90, 90, 6);
    const farmCenterLongitude = this.normalizeNullableNumber(source.farmCenterLongitude, -180, 180, 6);
    const farmDiameterMeters = this.normalizeNullablePositiveNumber(source.farmDiameterMeters, 10, 100000, 2);
    const farmRadiusMeters = farmDiameterMeters === null ? null : Number((farmDiameterMeters / 2).toFixed(2));
    const farmLocationConfigured =
      Boolean(source.farmLocationConfigured) &&
      farmCenterLatitude !== null &&
      farmCenterLongitude !== null &&
      farmDiameterMeters !== null;

    if (soilPhMin >= soilPhMax) {
      soilPhMin = DEFAULT_SYSTEM_SETTINGS.soilPhMin;
      soilPhMax = DEFAULT_SYSTEM_SETTINGS.soilPhMax;
    }

    return {
      moistureMinimum: this.normalizeNumber(source.moistureMinimum, DEFAULT_SYSTEM_SETTINGS.moistureMinimum, 0, 100, 1),
      maxAirTemperature: this.normalizeNumber(source.maxAirTemperature, DEFAULT_SYSTEM_SETTINGS.maxAirTemperature, 0, 80, 1),
      soilPhMin,
      soilPhMax,
      syncRateMinutes: ALLOWED_SYNC_RATES.has(syncRate) ? syncRate : DEFAULT_SYSTEM_SETTINGS.syncRateMinutes,
      autonomousPumpOverrides: typeof source.autonomousPumpOverrides === 'boolean'
        ? source.autonomousPumpOverrides
        : DEFAULT_SYSTEM_SETTINGS.autonomousPumpOverrides,
      farmLocationConfigured,
      farmCenterLatitude: farmLocationConfigured ? farmCenterLatitude : null,
      farmCenterLongitude: farmLocationConfigured ? farmCenterLongitude : null,
      farmDiameterMeters: farmLocationConfigured ? farmDiameterMeters : null,
      farmRadiusMeters: farmLocationConfigured ? farmRadiusMeters : null,
      farmCoverageAreaSquareMeters: farmLocationConfigured && farmRadiusMeters !== null
        ? Number((Math.PI * farmRadiusMeters * farmRadiusMeters).toFixed(2))
        : null,
      farmLocationCapturedAt: farmLocationConfigured && typeof source.farmLocationCapturedAt === 'string' && source.farmLocationCapturedAt.trim()
        ? source.farmLocationCapturedAt
        : null,
      farmBoundaryPoints: farmLocationConfigured
        ? this.normalizeBoundaryPoints(source.farmBoundaryPoints)
        : [],
      liveDataSourceUrl: READ_ONLY_DATA_SOURCE_URL,
      updatedAt: typeof source.updatedAt === 'string' && source.updatedAt.trim() ? source.updatedAt : null
    };
  }

  private normalizeBoundaryPoints(points: unknown): FarmBoundaryPoint[] {
    if (!Array.isArray(points)) {
      return [];
    }

    return points
      .map((point) => {
        const typedPoint = point as Partial<FarmBoundaryPoint>;
        const latitude = this.normalizeNullableNumber(typedPoint.latitude, -90, 90, 6);
        const longitude = this.normalizeNullableNumber(typedPoint.longitude, -180, 180, 6);
        const bearingDegrees = this.normalizeNullableNumber(typedPoint.bearingDegrees, 0, 360, 0);

        if (latitude === null || longitude === null || bearingDegrees === null) {
          return null;
        }

        return {
          label: typeof typedPoint.label === 'string' && typedPoint.label.trim() ? typedPoint.label : `${bearingDegrees} deg`,
          bearingDegrees,
          latitude,
          longitude
        };
      })
      .filter((point): point is FarmBoundaryPoint => point !== null);
  }

  private normalizeNumber(
    value: number | string | undefined,
    fallback: number,
    min: number,
    max: number,
    digits = 1
  ): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      return fallback;
    }

    const clamped = Math.min(Math.max(parsed, min), max);
    return Number(clamped.toFixed(digits));
  }

  private normalizeNullableNumber(
    value: number | string | null | undefined,
    min: number,
    max: number,
    digits = 1
  ): number | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }

    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      return null;
    }

    const clamped = Math.min(Math.max(parsed, min), max);
    return Number(clamped.toFixed(digits));
  }

  private normalizeNullablePositiveNumber(
    value: number | string | null | undefined,
    min: number,
    max: number,
    digits = 2
  ): number | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }

    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      return null;
    }

    const clamped = Math.min(Math.max(parsed, min), max);
    return Number(clamped.toFixed(digits));
  }
}
