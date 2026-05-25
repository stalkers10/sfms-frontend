import { ComponentFixture, TestBed } from '@angular/core/testing';

import { FieldTelemetry } from './field-telemetry';

describe('FieldTelemetry', () => {
  let component: FieldTelemetry;
  let fixture: ComponentFixture<FieldTelemetry>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FieldTelemetry]
    })
    .compileComponents();

    fixture = TestBed.createComponent(FieldTelemetry);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
