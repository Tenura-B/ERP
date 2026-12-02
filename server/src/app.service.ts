import { Injectable } from '@nestjs/common';

export interface ApiInfo {
  service: string;
  status: string;
}

@Injectable()
export class AppService {
  getInfo(): ApiInfo {
    return {
      service: 'DrinkFlow ERP API',
      status: 'running',
    };
  }
}
