import { ChangeDetectorRef, Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, NgForm } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiService } from '../services/api';
import { finalize, timeout } from 'rxjs';

@Component({
  selector: 'app-auth',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './auth.html',
  styleUrls: ['./auth.scss']
})
export class AuthComponent {
  isLogin = true;
  errorMsg = '';
  successMsg = '';
  loading = false;
  readonly requestTimeoutMs = 15000;

  loginData = { username: '', password: '' };
  signupData = { username: '', password: '', fullName: '', email: '' };

  constructor(
    private api: ApiService,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {}

  toggle() {
    this.isLogin = !this.isLogin;
    this.loading = false;
    this.errorMsg = '';
    this.successMsg = '';
    this.cdr.detectChanges(); 
  }

  onLogin(form: NgForm) {
    this.errorMsg = '';
    this.successMsg = '';

    if (form.invalid) {
      this.handleInvalidForm(form);
      return;
    }

    this.loading = true;
    this.cdr.detectChanges();

    this.api.login(this.loginData.username, this.loginData.password).pipe(
      timeout(this.requestTimeoutMs),
      finalize(() => {
        this.loading = false;
        this.cdr.detectChanges();
      })
    ).subscribe({
      next: (res) => {
        localStorage.setItem('sfms_token', res.token);
        localStorage.setItem('sfms_user', JSON.stringify(res.user));
        void this.router.navigate(['/dashboard']);
      },
      error: (err) => {
        this.errorMsg = this.mapAuthError(err, 'Login failed. Please try again.');
        this.cdr.detectChanges();
      }
    });
  }

  onSignup(form: NgForm) {
    this.errorMsg = '';
    this.successMsg = '';

    if (form.invalid) {
      this.handleInvalidForm(form);
      return;
    }

    this.loading = true;
    this.cdr.detectChanges();

    this.api.signup(this.signupData).pipe(
      timeout(this.requestTimeoutMs),
      finalize(() => {
        this.loading = false;
        this.cdr.detectChanges();
      })
    ).subscribe({
      next: (res) => {
        this.isLogin = true;
        this.successMsg = res.message || 'Account created successfully. Please login.';
        this.loginData.username = this.signupData.username;
        this.loginData.password = '';
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.errorMsg = this.mapAuthError(err, 'Signup failed. Please try again.');
        this.cdr.detectChanges();
      }
    });
  }

  private handleInvalidForm(form: NgForm) {
    form.control.markAllAsTouched();
    this.errorMsg = 'Please fill in all required fields correctly.';
    this.cdr.detectChanges();
  }

  private mapAuthError(err: any, fallback: string): string {
    if (err?.name === 'TimeoutError') {
      return 'Request timed out. Please try again.';
    }

    if (err?.status === 401 || err?.status === 403) {
      return 'Invalid credentials.';
    }

    return err?.error?.error || fallback;
  }
}
