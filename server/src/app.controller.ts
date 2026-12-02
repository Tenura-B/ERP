import { Controller, Get } from '@nestjs/common';
import { AppService, type ApiInfo } from './app.service.js';
import { Public } from './modules/auth/auth.decorators.js';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Public()
  @Get()
  getInfo(): ApiInfo {
    return this.appService.getInfo();
  }
}
