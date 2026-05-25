import { Routes } from '@angular/router';
import { AuthComponent } from './auth/auth';
import { Dashboard } from './dashboard/dashboard';
import { FieldTelemetry } from './field-telemetry/field-telemetry';
import { Analytics } from './analytics/analytics';
import { authGuard } from './guards/auth-guard';
import { Settings } from './settings/settings';
import { Support } from './support/support';
import { AlertsPage } from './alerts/alerts';
import { HistoryPage } from './history/history';

export const routes: Routes = [
  { path: 'auth', component: AuthComponent },
  { path: 'dashboard', component: Dashboard, canActivate: [authGuard] },
  { path: 'alerts', component: AlertsPage, canActivate: [authGuard] },
  { path: 'history', component: HistoryPage, canActivate: [authGuard] },
  { path: 'telemetry', component: FieldTelemetry, canActivate: [authGuard] },
  { path: 'analytics', component: Analytics, canActivate: [authGuard] },
  { path: 'settings', component: Settings, canActivate: [authGuard] },
  { path: 'it-support', component: Support, canActivate: [authGuard] },
  { path: '', redirectTo: 'auth', pathMatch: 'full' },
  { path: '**', redirectTo: 'auth' },
];

