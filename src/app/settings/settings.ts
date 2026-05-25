import { CommonModule } from '@angular/common';
import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  DEFAULT_SYSTEM_SETTINGS,
  FarmBoundaryPoint,
  SystemSettings,
  SystemSettingsService
} from '../services/system-settings';
import { CommandHeaderComponent } from '../command-header/command-header';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, CommandHeaderComponent],
  templateUrl: './settings.html',
  styleUrls: ['./settings.scss']
})
export class Settings implements OnInit {
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly capturingLocation = signal(false);
  readonly feedbackMessage = signal('');
  readonly feedbackTone = signal<'info' | 'success' | 'warning'>('info');

  settingsForm: SystemSettings = { ...DEFAULT_SYSTEM_SETTINGS };

  readonly syncOptions = [
    { value: 2, label: 'Every 2 minutes (Real-time tracking)' },
    { value: 10, label: 'Every 10 minutes (Optimal power usage)' },
    { value: 60, label: 'Every 60 minutes (Low-bandwidth save)' },
    { value: 0, label: 'Manual polling control' }
  ];

  constructor(private systemSettings: SystemSettingsService) {}

  ngOnInit(): void {
    this.systemSettings.loadSettings().subscribe({
      next: (settings) => {
        this.settingsForm = { ...settings };
        this.loading.set(false);
      },
      error: () => {
        this.settingsForm = { ...this.systemSettings.getSnapshot() };
        this.feedbackTone.set('warning');
        this.feedbackMessage.set('Saved settings could not be loaded right now. Showing the latest local copy.');
        this.loading.set(false);
      }
    });
  }

  captureFarmCenter(): void {
    if (this.loading() || this.saving() || this.capturingLocation()) {
      return;
    }

    const diameterMeters = Number(this.settingsForm.farmDiameterMeters);
    if (!Number.isFinite(diameterMeters) || diameterMeters < 10) {
      this.feedbackTone.set('warning');
      this.feedbackMessage.set('Enter the farm diameter in meters before capturing the farm center.');
      return;
    }

    if (!('geolocation' in navigator)) {
      this.feedbackTone.set('warning');
      this.feedbackMessage.set('This device does not support location capture in the browser.');
      return;
    }

    this.capturingLocation.set(true);
    this.feedbackTone.set('info');
    this.feedbackMessage.set('Capturing the farm center from this device...');

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const latitude = Number(position.coords.latitude.toFixed(6));
        const longitude = Number(position.coords.longitude.toFixed(6));
        const radiusMeters = Number((diameterMeters / 2).toFixed(2));

        this.settingsForm = {
          ...this.settingsForm,
          farmLocationConfigured: true,
          farmCenterLatitude: latitude,
          farmCenterLongitude: longitude,
          farmDiameterMeters: Number(diameterMeters.toFixed(2)),
          farmRadiusMeters: radiusMeters,
          farmCoverageAreaSquareMeters: Number((Math.PI * radiusMeters * radiusMeters).toFixed(2)),
          farmLocationCapturedAt: new Date().toISOString(),
          farmBoundaryPoints: this.buildBoundaryPreviewPoints(latitude, longitude, radiusMeters)
        };

        this.feedbackTone.set('success');
        this.feedbackMessage.set('Farm center captured. Save the settings to use this farm boundary for live readings.');
        this.capturingLocation.set(false);
      },
      (error) => {
        this.feedbackTone.set('warning');
        this.feedbackMessage.set(this.mapGeolocationError(error));
        this.capturingLocation.set(false);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0
      }
    );
  }

  onSaveSettings(): void {
    if (this.loading() || this.saving() || this.capturingLocation()) {
      return;
    }

    if (this.settingsForm.soilPhMin >= this.settingsForm.soilPhMax) {
      this.feedbackTone.set('warning');
      this.feedbackMessage.set('The soil pH minimum must stay below the maximum.');
      return;
    }

    if (this.settingsForm.farmDiameterMeters !== null && !this.settingsForm.farmLocationConfigured) {
      this.feedbackTone.set('warning');
      this.feedbackMessage.set('Capture the farm center after entering the farm diameter, then save the settings.');
      return;
    }

    this.saving.set(true);
    this.feedbackTone.set('info');
    this.feedbackMessage.set('Saving your system settings...');

    this.systemSettings.saveSettings(this.settingsForm).subscribe({
      next: (settings) => {
        this.settingsForm = { ...settings };
        this.feedbackTone.set('success');
        this.feedbackMessage.set('System settings updated successfully.');
        this.saving.set(false);
      },
      error: (error) => {
        this.feedbackTone.set('warning');
        this.feedbackMessage.set(error?.error?.error || error?.error?.message || 'The settings could not be saved right now.');
        this.saving.set(false);
      }
    });
  }

  getSaveLabel(): string {
    if (this.loading()) {
      return 'Loading Settings...';
    }

    if (this.capturingLocation()) {
      return 'Capturing Farm Center...';
    }

    if (this.saving()) {
      return 'Saving Changes...';
    }

    return 'Save Monitoring Settings';
  }

  getCaptureLabel(): string {
    if (this.capturingLocation()) {
      return 'Capturing...';
    }

    return this.settingsForm.farmLocationConfigured ? 'Capture Farm Center Again' : 'Capture Farm Center Here';
  }

  getFeedbackClass(): string {
    if (this.feedbackTone() === 'warning') {
      return 'settings-feedback settings-feedback--warning';
    }

    if (this.feedbackTone() === 'success') {
      return 'settings-feedback settings-feedback--success';
    }

    return 'settings-feedback';
  }

  getUpdatedAtLabel(): string {
    if (!this.settingsForm.updatedAt) {
      return 'Saved settings will appear here after the first update.';
    }

    const parsed = new Date(this.settingsForm.updatedAt);
    if (Number.isNaN(parsed.getTime())) {
      return this.settingsForm.updatedAt;
    }

    return parsed.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  getFarmLocationStatusLabel(): string {
    return this.settingsForm.farmLocationConfigured ? 'Farm boundary ready' : 'Farm location needed';
  }

  getFarmLocationStatusClass(): string {
    return this.settingsForm.farmLocationConfigured
      ? 'location-status location-status--ready'
      : 'location-status';
  }

  getFarmCoverageLabel(): string {
    if (this.settingsForm.farmCoverageAreaSquareMeters === null) {
      return 'Awaiting farm center capture';
    }

    return `${this.settingsForm.farmCoverageAreaSquareMeters.toLocaleString()} sq m covered`;
  }

  getFarmRadiusLabel(): string {
    if (this.settingsForm.farmRadiusMeters === null) {
      return '--';
    }

    return `${this.settingsForm.farmRadiusMeters.toLocaleString()} m`;
  }

  getFarmDiameterLabel(): string {
    if (this.settingsForm.farmDiameterMeters === null) {
      return '--';
    }

    return `${this.settingsForm.farmDiameterMeters.toLocaleString()} m`;
  }

  getFarmBoundaryPreview(): FarmBoundaryPoint[] {
    return this.settingsForm.farmBoundaryPoints.slice(0, 4);
  }

  formatCoordinate(value: number | null): string {
    if (value === null || !Number.isFinite(value)) {
      return '--';
    }

    return value.toFixed(6);
  }

  getCapturedAtLabel(): string {
    if (!this.settingsForm.farmLocationCapturedAt) {
      return 'Not captured yet';
    }

    const parsed = new Date(this.settingsForm.farmLocationCapturedAt);
    if (Number.isNaN(parsed.getTime())) {
      return this.settingsForm.farmLocationCapturedAt;
    }

    return parsed.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  private mapGeolocationError(error: GeolocationPositionError): string {
    if (error.code === error.PERMISSION_DENIED) {
      return 'Location access was denied. Allow location access, then try again from the center of the farm.';
    }

    if (error.code === error.POSITION_UNAVAILABLE) {
      return 'The device could not determine its current location right now.';
    }

    if (error.code === error.TIMEOUT) {
      return 'The device took too long to capture the location. Please try again.';
    }

    return 'The farm center could not be captured right now.';
  }

  private buildBoundaryPreviewPoints(latitude: number, longitude: number, radiusMeters: number): FarmBoundaryPoint[] {
    const bearings = [0, 45, 90, 135, 180, 225, 270, 315];
    return bearings.map((bearingDegrees) => {
      const projected = this.projectCoordinate(latitude, longitude, radiusMeters, bearingDegrees);
      return {
        label: `${bearingDegrees} deg`,
        bearingDegrees,
        latitude: projected.latitude,
        longitude: projected.longitude
      };
    });
  }

  private projectCoordinate(latitude: number, longitude: number, distanceMeters: number, bearingDegrees: number) {
    const earthRadiusMeters = 6371000;
    const angularDistance = distanceMeters / earthRadiusMeters;
    const bearing = this.toRadians(bearingDegrees);
    const startLat = this.toRadians(latitude);
    const startLon = this.toRadians(longitude);

    const projectedLat = Math.asin(
      Math.sin(startLat) * Math.cos(angularDistance) +
      Math.cos(startLat) * Math.sin(angularDistance) * Math.cos(bearing)
    );

    const projectedLon = startLon + Math.atan2(
      Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(startLat),
      Math.cos(angularDistance) - Math.sin(startLat) * Math.sin(projectedLat)
    );

    return {
      latitude: Number(this.toDegrees(projectedLat).toFixed(6)),
      longitude: Number((((this.toDegrees(projectedLon) + 540) % 360) - 180).toFixed(6))
    };
  }

  private toRadians(value: number): number {
    return (value * Math.PI) / 180;
  }

  private toDegrees(value: number): number {
    return (value * 180) / Math.PI;
  }
}
