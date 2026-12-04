import { Body, Controller, Delete, Param, Patch, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';
import { ProductsService } from './products.service.js';

const productSchema = z.object({
  sku: z.string().trim().optional().default(''),
  barcode: z.string().trim().optional().default(''),
  name: z.string().trim().min(1),
  brand: z.string().trim().min(1),
  category: z.string().trim().min(1),
  variant: z.string().trim().min(1),
  bottlesPerPack: z.coerce.number().int().min(1).optional().default(6),
  bottlesPerCarton: z.coerce.number().int().min(1).optional().default(12),
  bottlesPerCase: z.coerce.number().int().min(1),
  purchasePricePerBottle: z.coerce.number().min(0),
  sellingPricePerBottle: z.coerce.number().min(0),
  packPrice: z.coerce.number().min(0).nullable().optional(),
  cartonPrice: z.coerce.number().min(0).nullable().optional(),
  wholesalePricePerCase: z.coerce.number().min(0),
  lowStockThresholdCases: z.coerce.number().int().min(0),
  brandColor: z.string().trim().default('#163b6b'),
  active: z.boolean().default(true),
  customerPrices: z.record(z.string(), z.coerce.number()).optional(),
  openingCases: z.coerce.number().int().min(0).optional().default(0),
  openingZone: z
    .enum([
      'Chilled Beverage Bay',
      'Ambient High-Bay',
      'Water & Juice Rack',
      'Quarantine Zone',
    ])
    .optional()
    .default('Ambient High-Bay'),
  openingExpiryDate: z.string().trim().optional(),
  openingBatchNumber: z.string().trim().optional(),
});

const archiveSchema = z.object({
  active: z.boolean(),
});

@RequirePermissions('products:write')
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Post()
  create(
    @Body({ schema: productSchema }) body: z.infer<typeof productSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.productsService.save(undefined, body, actor);
  }

  @Put(':id')
  update(
    @Param('id') id: string,
    @Body({ schema: productSchema }) body: z.infer<typeof productSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.productsService.save(id, body, actor);
  }

  @Patch(':id/archive')
  archive(
    @Param('id') id: string,
    @Body({ schema: archiveSchema }) body: z.infer<typeof archiveSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.productsService.setActive(id, body.active, actor);
  }

  @Delete(':id')
  remove(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.productsService.remove(id, actor);
  }
}
