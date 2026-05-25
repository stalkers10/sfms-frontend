import { Component } from '@angular/core';
import { CommandHeaderComponent } from '../command-header/command-header';

@Component({
  selector: 'app-support',
  standalone: true,
  imports: [CommandHeaderComponent],
  templateUrl: './support.html',
  styleUrl: './support.scss',
})
export class Support {
  constructor() {
  }
  protected onClearLogs(){


  }

}
