import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment.generated';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private base = environment.apiBaseUrl;

  constructor(private http: HttpClient) {}

  private headers(): HttpHeaders {
    const token = localStorage.getItem('sfms_token') || '';
    return new HttpHeaders({ Authorization: `Bearer ${token}` });
  }
 
  // Auth
  login(username: string, password: string): Observable<any> {
    return this.http.post(`${this.base}/auth/login`, { username, password });

  }

  signup(data: any): Observable<any> {
    return this.http.post(`${this.base}/auth/signup`, data);

  }

  // Sensors
  getLatestSensors(): Observable<any> {
    return this.http.get(`${this.base}/sensors/latest`, { headers: this.headers() });
  }

  getSensorHistory(sensor: string, limit = 50, start?: string | null, end?: string | null): Observable<any> {
    let params = new HttpParams()
      .set('sensor', sensor)
      .set('limit', String(limit));

    if (start) {
      params = params.set('start', start);
    }

    if (end) {
      params = params.set('end', end);
    }

    return this.http.get(`${this.base}/sensors/history`, { headers: this.headers(), params });
  }

  getHistory(limit = 100, sensor?: string | null, start?: string | null, end?: string | null): Observable<any> {
    let params = new HttpParams().set('limit', String(limit));

    if (sensor) {
      params = params.set('sensor', sensor);
    }

    if (start) {
      params = params.set('start', start);
    }

    if (end) {
      params = params.set('end', end);
    }

    return this.http.get(`${this.base}/history`, { headers: this.headers(), params });
  }

  // Alerts
  getAlerts(): Observable<any> {
    return this.http.get(`${this.base}/alerts`, { headers: this.headers() });
  }

  // Command center system state
  getSystemStatus(): Observable<any> {
    return this.http.get(`${this.base}/system/status`, { headers: this.headers() });
  }

  getSystemSettings(): Observable<any> {
    return this.http.get(`${this.base}/settings`, { headers: this.headers() });
  }

  updateSystemSettings(settings: any): Observable<any> {
    return this.http.put(`${this.base}/settings`, settings, { headers: this.headers() });
  }

  startOperations(): Observable<any> {
    return this.http.post(`${this.base}/system/start`, {}, { headers: this.headers() });
  }

  emergencyStop(): Observable<any> {
    return this.http.post(`${this.base}/system/emergency-stop`, {}, { headers: this.headers() });
  }

  resumeOperations(): Observable<any> {
    return this.http.post(`${this.base}/system/resume`, {}, { headers: this.headers() });
  }

  getFarmGallery(): Observable<any> {
    return this.http.get(`${this.base}/system/gallery`, { headers: this.headers() });
  }

  getWeatherOverview(): Observable<any> {
    return this.http.get(`${this.base}/weather/overview`, { headers: this.headers() });
  }

  // Actuators
  getActuators(): Observable<any> {
    return this.http.get(`${this.base}/actuators`, { headers: this.headers() });
  }

  // Weekly report
  getWeeklyReport(start?: string | null, end?: string | null): Observable<any> {
    let params = new HttpParams();

    if (start) {
      params = params.set('start', start);
    }

    if (end) {
      params = params.set('end', end);
    }

    return this.http.get(`${this.base}/report/weekly`, { headers: this.headers(), params });
  }

  downloadWeeklyReportPdf(start?: string | null, end?: string | null): Observable<Blob> {
    let params = new HttpParams();

    if (start) {
      params = params.set('start', start);
    }

    if (end) {
      params = params.set('end', end);
    }

    return this.http.get(`${this.base}/report/weekly/pdf`, {
      headers: this.headers(),
      params,
      responseType: 'blob'
    });
  }
}
