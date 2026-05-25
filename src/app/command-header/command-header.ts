import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, OnDestroy, OnInit, Output, SimpleChanges, signal } from '@angular/core';
import { ApiService } from '../services/api';
import { SystemSettingsService } from '../services/system-settings';

type SystemStatus = {
  networkLabel: string;
  networkLevel: 'optimal' | 'warning' | 'critical' | 'info';
  operationsLabel: string;
  engineState: string;
  emergencyStopActive: boolean;
  lastSyncAt: string | null;
  monitorAvailable?: boolean;
  locationConfigured?: boolean;
};

const DEFAULT_STATUS: SystemStatus = {
  networkLabel: 'Waiting for readings',
  networkLevel: 'warning',
  operationsLabel: 'Ready to start',
  engineState: 'awaiting-startup',
  emergencyStopActive: false,
  lastSyncAt: null
};

type ActionMode = 'start' | 'resume' | 'pause';

@Component({
  selector: 'app-command-header',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './command-header.html',
  styleUrl: './command-header.scss'
})
export class CommandHeaderComponent implements OnInit, OnDestroy, OnChanges {
  @Input() title = 'Smart Farm Management';
  @Input() searchPlaceholder = 'Search...';
  @Input() searchValue = '';
  @Output() searchValueChange = new EventEmitter<string>();
  @Output() searchSubmit = new EventEmitter<void>();

  readonly draftSearch = signal('');
  readonly systemStatus = signal<SystemStatus>(DEFAULT_STATUS);
  readonly busy = signal(false);
  readonly feedbackMessage = signal('');
  readonly feedbackTone = signal<'info' | 'warning' | 'success'>('info');

  private interval: ReturnType<typeof setInterval> | null = null;

  constructor(
    private api: ApiService,
    private systemSettings: SystemSettingsService
  ) {}

  ngOnInit() {
    this.draftSearch.set(this.searchValue);
    this.systemSettings.loadSettings().subscribe({
      next: () => {
        this.fetchStatus();
        this.startRefreshLoop();
      },
      error: () => {
        this.fetchStatus();
        this.startRefreshLoop();
      }
    });
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['searchValue']) {
      this.draftSearch.set(this.searchValue ?? '');
    }
  }

  ngOnDestroy() {
    if (this.interval) {
      clearInterval(this.interval);
    }
  }

  onSearchInput(event: Event) {
    const value = (event.target as HTMLInputElement).value ?? '';
    this.draftSearch.set(value);
    this.searchValueChange.emit(value);
  }

  submitSearch() {
    this.searchSubmit.emit();
  }

  toggleOperations() {
    if (this.busy()) {
      return;
    }

    if (this.systemStatus().locationConfigured === false) {
      this.feedbackTone.set('warning');
      this.feedbackMessage.set('Set the farm location in System Settings before starting live monitoring.');
      return;
    }

    const actionMode = this.getActionMode();
    const confirmed = window.confirm(
      actionMode === 'start'
        ? 'Start live monitoring now?'
        : actionMode === 'resume'
          ? 'Resume farm operations and continue live monitoring?'
          : 'Pause farm operations now?'
    );

    if (!confirmed) {
      return;
    }

    this.busy.set(true);
    this.feedbackTone.set(actionMode === 'pause' ? 'warning' : 'success');
    this.feedbackMessage.set(
      actionMode === 'start'
        ? 'Starting live monitoring...'
        : actionMode === 'resume'
          ? 'Resuming farm operations...'
          : 'Pausing farm operations...'
    );

    const request =
      actionMode === 'start'
        ? this.api.startOperations()
        : actionMode === 'resume'
          ? this.api.resumeOperations()
          : this.api.emergencyStop();
    request.subscribe({
      next: (response) => {
        if (response.status) {
          this.systemStatus.set({ ...DEFAULT_STATUS, ...response.status });
        }

        this.feedbackTone.set(actionMode === 'pause' ? 'warning' : 'success');
        this.feedbackMessage.set(
          response.message ||
            (actionMode === 'start'
              ? 'Starting live monitoring now.'
              : actionMode === 'resume'
                ? 'Field operations resumed.'
                : 'Field operations are pausing now.')
        );
        this.busy.set(false);
        this.fetchStatus();
      },
      error: (err) => {
        this.feedbackTone.set('warning');
        this.feedbackMessage.set(err?.error?.message || err?.error?.error || 'This action could not be completed right now. Please try again.');
        this.busy.set(false);
        console.error(err);
      }
    });
  }

  isPaused(): boolean {
    const status = this.systemStatus();
    return status.emergencyStopActive || status.engineState === 'paused';
  }

  getActionLabel(): string {
    if (this.systemStatus().locationConfigured === false && !this.busy()) {
      return 'Set Farm Location';
    }

    if (this.busy()) {
      const actionMode = this.getActionMode();
      if (actionMode === 'start') return 'Starting...';
      if (actionMode === 'resume') return 'Resuming...';
      return 'Pausing...';
    }

    const actionMode = this.getActionMode();
    if (actionMode === 'start') return 'Start Monitoring';
    if (actionMode === 'resume') return 'Resume Operations';
    return 'Emergency Stop';
  }

  getActionIcon(): string {
    if (this.systemStatus().locationConfigured === false) {
      return 'location_on';
    }

    const actionMode = this.getActionMode();
    if (actionMode === 'start' || actionMode === 'resume') {
      return 'play_arrow';
    }

    return 'warning';
  }

  getActionClass(): string {
    if (this.systemStatus().locationConfigured === false) {
      return 'action-btn action-btn--resume';
    }

    return this.getActionMode() === 'pause' ? 'emergency-btn' : 'action-btn action-btn--resume';
  }

  getFeedbackClass(): string {
    return this.feedbackTone() === 'warning' ? 'feedback-pill feedback-pill--warning' : 'feedback-pill';
  }

  private getActionMode(): ActionMode {
    const status = this.systemStatus();
    if (status.emergencyStopActive || status.engineState === 'paused') {
      return 'resume';
    }

    if (status.engineState === 'running' || status.engineState === 'starting') {
      return 'pause';
    }

    return 'start';
  }

  private fetchStatus() {
    this.api.getSystemStatus().subscribe({
      next: (response) => {
        this.systemStatus.set({ ...DEFAULT_STATUS, ...(response.status ?? {}) });
      },
      error: () => {
        this.systemStatus.set({
          ...DEFAULT_STATUS,
          networkLabel: 'Unavailable',
          networkLevel: 'critical',
          operationsLabel: 'Unavailable'
        });
      }
    });
  }

  private startRefreshLoop(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }

    const refreshInterval = this.systemSettings.getRefreshIntervalMs();
    if (refreshInterval > 0) {
      this.interval = setInterval(() => this.fetchStatus(), refreshInterval);
    }
  }
}
